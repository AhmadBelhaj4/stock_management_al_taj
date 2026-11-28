async function nextNumero(conn, docType, year, prefix) {
  await conn.query(
    'INSERT INTO document_counters (doc_type, year, last_number) VALUES (?, ?, 0) ON DUPLICATE KEY UPDATE last_number = last_number',
    [docType, year]
  );
  const [[row]] = await conn.query(
    'SELECT last_number FROM document_counters WHERE doc_type = ? AND year = ? FOR UPDATE',
    [docType, year]
  );
  let n = row.last_number + 1;
  let numero;
  for (;;) {
    numero = `${prefix}-${year}-${String(n).padStart(6, '0')}`;
    const [ex] = await conn.query('SELECT id FROM factures_vente WHERE numero = ?', [numero]);
    if (ex.length === 0) break;
    n++;
  }
  await conn.query(
    'UPDATE document_counters SET last_number = ? WHERE doc_type = ? AND year = ?',
    [n, docType, year]
  );
  return numero;
}

module.exports = { nextNumero };
