import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import TvaCalculatorModal from './components/TvaCalculatorModal';
import Dashboard from './pages/Dashboard';
import Categories from './pages/Categories';
import Brands from './pages/Brands';
import Products from './pages/Products';
import Clients from './pages/Clients';
import Fournisseurs from './pages/Fournisseurs';
import FacturesVente from './pages/FacturesVente';
import Inventaire from './pages/Inventaire';
import CalculatriceTva from './pages/CalculatriceTva';

export default function App() {
  const [calcOpen, setCalcOpen] = useState(false);

  useEffect(() => {
    const handler = () => setCalcOpen(true);
    window.addEventListener('open-tva-calc', handler);
    return () => window.removeEventListener('open-tva-calc', handler);
  }, []);

  return (
    <BrowserRouter>
      <div className="app-layout">
        <Sidebar />
        <main className="main-content">
          <Routes>
            <Route path="/"                 element={<Dashboard />} />
            <Route path="/categories"       element={<Categories />} />
            <Route path="/brands"           element={<Brands />} />
            <Route path="/products"         element={<Products />} />
            <Route path="/clients"          element={<Clients />} />
            <Route path="/fournisseurs"     element={<Fournisseurs />} />
            <Route path="/factures-vente"   element={<FacturesVente />} />
            <Route path="/inventaire"       element={<Inventaire />} />
            <Route path="/factures-achat"   element={<Navigate to="/inventaire" replace />} />
            <Route path="/calculatrice-tva" element={<CalculatriceTva />} />
          </Routes>
        </main>
      </div>
      <button
        type="button"
        className="tva-fab"
        aria-label="Calculatrice TVA"
        title="Calculatrice TVA"
        onClick={() => setCalcOpen(true)}
      >
        🧮
      </button>
      <TvaCalculatorModal open={calcOpen} onClose={() => setCalcOpen(false)} />
    </BrowserRouter>
  );
}
