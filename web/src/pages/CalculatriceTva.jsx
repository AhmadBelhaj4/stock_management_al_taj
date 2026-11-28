import TvaCalculator from '../components/TvaCalculator';

export default function CalculatriceTva() {
  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Calculatrice TVA</h2>
          <p className="page-subtitle">Conversion rapide HT ↔ TTC (3 décimales, DT)</p>
        </div>
      </div>

      <div className="card" style={{ padding: 24, maxWidth: 620 }}>
        <TvaCalculator />
      </div>
    </div>
  );
}
