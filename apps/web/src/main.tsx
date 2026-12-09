import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { Layout } from './components/Layout';
import './index.css';
import { Afastamentos } from './pages/Afastamentos';
import { BancoHoras } from './pages/BancoHoras';
import { Fechamentos, MeusEspelhos } from './pages/Fechamentos';
import { MinhasSolicitacoes, Solicitacoes } from './pages/Solicitacoes';
import { CartaoPonto } from './pages/CartaoPonto';
import { ConfigurarMfa } from './pages/ConfigurarMfa';
import { Colaboradores } from './pages/Colaboradores';
import { Empresas } from './pages/Empresas';
import { Equipamentos } from './pages/Equipamentos';
import { Feriados } from './pages/Feriados';
import { Justificativas } from './pages/Justificativas';
import { Horarios } from './pages/Horarios';
import { Login } from './pages/Login';
import { MeuPonto } from './pages/MeuPonto';
import { MinhaConta } from './pages/MinhaConta';
import { Painel } from './pages/Painel';
import { Relatorios } from './pages/Relatorios';
import { EsqueciSenha, RedefinirSenha } from './pages/RecuperarSenha';
import { TrocarSenha } from './pages/TrocarSenha';
import { Usuarios } from './pages/Usuarios';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

function Rotas() {
  const { sessao, carregando } = useAuth();
  const local = useLocation();
  // O link do e-mail funciona mesmo com alguém logado neste navegador.
  if (local.pathname === '/redefinir-senha') return <RedefinirSenha />;
  if (carregando) return null;
  if (!sessao) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/esqueci-senha" element={<EsqueciSenha />} />
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  if (sessao.usuario.trocarSenha) {
    return (
      <Routes>
        <Route path="*" element={<TrocarSenha />} />
      </Routes>
    );
  }
  if (sessao.usuario.mfaPendente) {
    return (
      <Routes>
        <Route path="*" element={<ConfigurarMfa />} />
      </Routes>
    );
  }
  const gestor = sessao.usuario.perfil !== 'COLABORADOR';
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={gestor ? <Painel /> : <Navigate to="/meu-ponto" replace />} />
        <Route path="meu-ponto" element={<MeuPonto />} />
        <Route path="minha-conta" element={<MinhaConta />} />
        <Route path="minhas-solicitacoes" element={<MinhasSolicitacoes />} />
        <Route path="meus-espelhos" element={<MeusEspelhos />} />
        {gestor && (
          <>
            <Route path="cartao-ponto" element={<CartaoPonto />} />
            <Route path="banco-horas" element={<BancoHoras />} />
            <Route path="afastamentos" element={<Afastamentos />} />
            <Route path="solicitacoes" element={<Solicitacoes />} />
            <Route path="fechamentos" element={<Fechamentos />} />
            <Route path="fechamentos/:id" element={<Fechamentos />} />
            <Route path="colaboradores" element={<Colaboradores />} />
            <Route path="horarios" element={<Horarios />} />
            <Route path="empresas" element={<Empresas />} />
            <Route path="feriados" element={<Feriados />} />
            <Route path="justificativas" element={<Justificativas />} />
            <Route path="relatorios" element={<Relatorios />} />
            <Route path="relogios" element={<Equipamentos />} />
          </>
        )}
        {sessao.usuario.perfil === 'ADMIN' && <Route path="usuarios" element={<Usuarios />} />}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Rotas />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
