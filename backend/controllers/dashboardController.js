const pool = require('../db');
const { zeroFillDays, zeroFillMonths } = require('../utils/dashboardHelpers');

const fmt3Str = val => Number(val || 0).toFixed(3);

function buildLabel(row) {
  const size = row.size_value ? ` ${parseFloat(row.size_value)} ${row.size_unit || ''}`.trimEnd() : '';
  return `${row.product_name}${size}`;
}

exports.getDashboard = async (req, res, next) => {
  try {
    const rawDays = Number(req.query.days);
    const days = [7, 30, 90].includes(rawDays) ? rawDays : 30;

    const [[dbToday]] = await pool.query('SELECT DATE_FORMAT(CURDATE(), "%Y-%m-%d") AS today');
    const todayStr = dbToday.today;

    const [[threshRow]] = await pool.query("SELECT `value` FROM app_settings WHERE `key` = 'low_stock_threshold'");
    const threshold = threshRow && Number.isFinite(Number(threshRow.value)) ? Number(threshRow.value) : 10;

    const [[todayStats]] = await pool.query(
      `SELECT COALESCE(SUM(total_ttc), 0) AS revenue, COUNT(*) AS invoices
       FROM factures_vente
       WHERE date >= CURDATE() AND date < CURDATE() + INTERVAL 1 DAY`
    );

    const [[monthStats]] = await pool.query(
      `SELECT COALESCE(SUM(total_ttc), 0) AS revenue,
              COALESCE(SUM(total_tax), 0) AS tva_collected,
              COUNT(*) AS invoices
       FROM factures_vente
       WHERE date >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
         AND date < DATE_FORMAT(CURDATE(), '%Y-%m-01') + INTERVAL 1 MONTH`
    );

    const [[prevMonthStats]] = await pool.query(
      `SELECT COALESCE(SUM(total_ttc), 0) AS revenue,
              COALESCE(SUM(total_tax), 0) AS tva_collected
       FROM factures_vente
       WHERE date >= DATE_FORMAT(CURDATE(), '%Y-%m-01') - INTERVAL 1 MONTH
         AND date < DATE_FORMAT(CURDATE(), '%Y-%m-01')`
    );

    const [[marginRow]] = await pool.query(
      `SELECT COALESCE(SUM(l.line_total_ht - l.quantity * pv.purchase_price_ht), 0) AS est_margin_ht
       FROM facture_vente_lignes l
       JOIN factures_vente fv ON l.facture_id = fv.id
       JOIN product_variants pv ON l.variant_id = pv.id
       WHERE fv.date >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
         AND fv.date < DATE_FORMAT(CURDATE(), '%Y-%m-01') + INTERVAL 1 MONTH`
    );

    const [[recvRow]] = await pool.query(
      `SELECT COALESCE(SUM(GREATEST(net_a_payer - amount_paid, 0)), 0) AS total,
              COUNT(*) AS invoices,
              COALESCE(MAX(DATEDIFF(CURDATE(), DATE(date))), 0) AS oldest_days
       FROM factures_vente
       WHERE payment_status <> 'paid'`
    );

    const [[stockRow]] = await pool.query(
      `SELECT COUNT(*) AS variants,
              COALESCE(SUM(stock_quantity), 0) AS units,
              COALESCE(SUM(stock_quantity * purchase_price_ttc), 0) AS value_cost_ttc,
              COALESCE(SUM(stock_quantity * selling_price_ttc), 0) AS value_sell_ttc,
              COALESCE(SUM(CASE WHEN stock_quantity > 0 AND stock_quantity <= ? THEN 1 ELSE 0 END), 0) AS low_count,
              COALESCE(SUM(CASE WHEN stock_quantity <= 0 THEN 1 ELSE 0 END), 0) AS out_count
       FROM product_variants`,
      [threshold]
    );

    const [dayRows] = await pool.query(
      `SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, COALESCE(SUM(total_ttc), 0) AS revenue
       FROM factures_vente
       WHERE date >= CURDATE() - INTERVAL ? DAY AND date < CURDATE() + INTERVAL 1 DAY
       GROUP BY DATE_FORMAT(date, '%Y-%m-%d')
       ORDER BY date ASC`,
      [days - 1]
    );

    const [monthRows] = await pool.query(
      `SELECT DATE_FORMAT(date, '%Y-%m') AS month, COALESCE(SUM(total_ttc), 0) AS revenue
       FROM factures_vente
       WHERE date >= DATE_FORMAT(CURDATE(), '%Y-%m-01') - INTERVAL 11 MONTH
         AND date < DATE_FORMAT(CURDATE(), '%Y-%m-01') + INTERVAL 1 MONTH
       GROUP BY DATE_FORMAT(date, '%Y-%m')
       ORDER BY month ASC`
    );

    const [splitRows] = await pool.query(
      `SELECT payment_status, COUNT(*) AS count, COALESCE(SUM(net_a_payer), 0) AS amount
       FROM factures_vente
       GROUP BY payment_status`
    );
    const payment_split = {
      paid: { count: 0, amount: '0.000' },
      partial: { count: 0, amount: '0.000' },
      unpaid: { count: 0, amount: '0.000' },
    };
    for (const r of splitRows) {
      if (payment_split[r.payment_status]) {
        payment_split[r.payment_status] = { count: Number(r.count), amount: fmt3Str(r.amount) };
      }
    }

    const [topProdRows] = await pool.query(
      `SELECT pv.id AS variant_id, p.name AS product_name, pv.size_value, pv.size_unit,
              COALESCE(SUM(l.quantity), 0) AS qty,
              COALESCE(SUM(l.line_total_ttc), 0) AS revenue
       FROM facture_vente_lignes l
       JOIN factures_vente fv ON l.facture_id = fv.id
       JOIN product_variants pv ON l.variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       WHERE fv.date >= CURDATE() - INTERVAL ? DAY
       GROUP BY pv.id, p.name, pv.size_value, pv.size_unit
       ORDER BY revenue DESC
       LIMIT 5`,
      [days - 1]
    );

    const [topClientRows] = await pool.query(
      `SELECT cl.id AS client_id, cl.name, COUNT(*) AS invoices, COALESCE(SUM(fv.total_ttc), 0) AS revenue
       FROM factures_vente fv
       JOIN clients cl ON fv.client_id = cl.id
       WHERE fv.date >= CURDATE() - INTERVAL ? DAY
       GROUP BY cl.id, cl.name
       ORDER BY revenue DESC
       LIMIT 5`,
      [days - 1]
    );

    const [debtorRows] = await pool.query(
      `SELECT cl.id AS client_id, cl.name, COUNT(*) AS invoices,
              COALESCE(SUM(GREATEST(fv.net_a_payer - fv.amount_paid, 0)), 0) AS remaining,
              COALESCE(MAX(DATEDIFF(CURDATE(), DATE(fv.date))), 0) AS oldest_days
       FROM factures_vente fv
       JOIN clients cl ON fv.client_id = cl.id
       WHERE fv.payment_status <> 'paid'
       GROUP BY cl.id, cl.name
       HAVING remaining > 0
       ORDER BY remaining DESC
       LIMIT 5`
    );

    const [alertRows] = await pool.query(
      `SELECT pv.id AS variant_id, p.name AS product_name, pv.size_value, pv.size_unit, pv.stock_quantity,
              COALESCE((
                SELECT SUM(l.quantity)
                FROM facture_vente_lignes l
                JOIN factures_vente fv ON l.facture_id = fv.id
                WHERE l.variant_id = pv.id AND fv.date >= CURDATE() - INTERVAL 30 DAY
              ), 0) AS sold_30d
       FROM product_variants pv
       JOIN products p ON pv.product_id = p.id`
    );

    const stock_alerts = alertRows
      .map(r => {
        const stock = Number(r.stock_quantity);
        const avgDaily = Number(r.sold_30d) / 30;
        const daysLeft = avgDaily > 0 ? Math.floor(stock / avgDaily) : null;
        return {
          variant_id: r.variant_id,
          label: buildLabel(r),
          stock,
          avg_daily: Number(avgDaily.toFixed(2)),
          days_left: daysLeft,
        };
      })
      .filter(a => a.stock <= threshold || (a.days_left !== null && a.days_left <= 14))
      .sort((a, b) => {
        if (a.stock <= 0 && b.stock > 0) return -1;
        if (b.stock <= 0 && a.stock > 0) return 1;
        if (a.days_left === null && b.days_left === null) return a.stock - b.stock;
        if (a.days_left === null) return 1;
        if (b.days_left === null) return -1;
        return a.days_left - b.days_left;
      })
      .slice(0, 8);

    const [recentInvoices] = await pool.query(
      `SELECT fv.id, fv.numero, cl.name AS client_name, fv.date, fv.net_a_payer, fv.payment_status
       FROM factures_vente fv
       JOIN clients cl ON fv.client_id = cl.id
       ORDER BY fv.date DESC, fv.id DESC
       LIMIT 8`
    );

    const [recentMovements] = await pool.query(
      `SELECT sm.id, p.name AS product_name, pv.size_value, pv.size_unit, sm.delta, sm.note, sm.created_at
       FROM stock_movements sm
       JOIN product_variants pv ON sm.variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT 8`
    );

    const [[counts]] = await pool.query(
      `SELECT
        (SELECT COUNT(*) FROM products) AS products,
        (SELECT COUNT(*) FROM product_variants) AS variants,
        (SELECT COUNT(*) FROM clients) AS clients,
        (SELECT COUNT(*) FROM categories) AS categories,
        (SELECT COUNT(*) FROM brands) AS brands`
    );

    res.json({
      success: true,
      data: {
        today: { revenue: fmt3Str(todayStats.revenue), invoices: Number(todayStats.invoices) },
        month: {
          revenue: fmt3Str(monthStats.revenue),
          revenue_prev: fmt3Str(prevMonthStats.revenue),
          invoices: Number(monthStats.invoices),
          tva_collected: fmt3Str(monthStats.tva_collected),
          tva_collected_prev: fmt3Str(prevMonthStats.tva_collected),
          est_margin_ht: fmt3Str(marginRow.est_margin_ht),
        },
        receivables: {
          total: fmt3Str(recvRow.total),
          invoices: Number(recvRow.invoices),
          oldest_days: Number(recvRow.oldest_days),
        },
        stock: {
          variants: Number(stockRow.variants),
          units: Number(stockRow.units),
          value_cost_ttc: fmt3Str(stockRow.value_cost_ttc),
          value_sell_ttc: fmt3Str(stockRow.value_sell_ttc),
          low_count: Number(stockRow.low_count),
          out_count: Number(stockRow.out_count),
          threshold,
        },
        series_days: zeroFillDays(dayRows, days, todayStr),
        series_months: zeroFillMonths(monthRows, 12, todayStr),
        payment_split,
        top_products: topProdRows.map(r => ({
          variant_id: r.variant_id,
          label: buildLabel(r),
          qty: Number(r.qty),
          revenue: fmt3Str(r.revenue),
        })),
        top_clients: topClientRows.map(r => ({
          client_id: r.client_id,
          name: r.name,
          invoices: Number(r.invoices),
          revenue: fmt3Str(r.revenue),
        })),
        debtors: debtorRows.map(r => ({
          client_id: r.client_id,
          name: r.name,
          invoices: Number(r.invoices),
          remaining: fmt3Str(r.remaining),
          oldest_days: Number(r.oldest_days),
        })),
        stock_alerts,
        recent_invoices: recentInvoices.map(r => ({
          id: r.id,
          numero: r.numero,
          client_name: r.client_name,
          date: r.date,
          net_a_payer: fmt3Str(r.net_a_payer),
          payment_status: r.payment_status,
        })),
        recent_movements: recentMovements.map(r => ({
          id: r.id,
          label: buildLabel(r),
          delta: Number(r.delta),
          note: r.note,
          created_at: r.created_at,
        })),
        counts: {
          products: Number(counts.products),
          variants: Number(counts.variants),
          clients: Number(counts.clients),
          categories: Number(counts.categories),
          brands: Number(counts.brands),
        },
      },
    });
  } catch (err) {
    next(err);
  }
};
