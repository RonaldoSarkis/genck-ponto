import { Building2, ClipboardList, FileSignature, Inbox, Lock, Plane, Scale, CalendarClock, CalendarOff, Clock, FileBarChart, FileCheck, HardDrive, Fingerprint, LayoutDashboard, LogOut, Menu, ShieldCheck, UserCircle, Users, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';
import { Avisos } from './Avisos';
import { Logo } from './Logo';

const MENU = [
  { para: '/', rotulo: 'Painel', icone: LayoutDashboard, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/cartao-ponto', rotulo: 'Cartão de ponto', icone: CalendarClock, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/solicitacoes', rotulo: 'Solicitações', icone: Inbox, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/fechamentos', rotulo: 'Fechamento', icone: Lock, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/banco-horas', rotulo: 'Banco de horas', icone: Scale, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/afastamentos', rotulo: 'Férias e afastamentos', icone: Plane, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/colaboradores', rotulo: 'Colaboradores', icone: Users, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/horarios', rotulo: 'Horários', icone: Clock, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/relatorios', rotulo: 'Relatórios', icone: FileBarChart, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/justificativas', rotulo: 'Justificativas', icone: FileCheck, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/feriados', rotulo: 'Feriados', icone: CalendarOff, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/relogios', rotulo: 'Relógios e AFD', icone: HardDrive, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/empresas', rotulo: 'Empresas', icone: Building2, perfis: ['ADMIN', 'GESTOR'] },
  { para: '/usuarios', rotulo: 'Usuários', icone: ShieldCheck, perfis: ['ADMIN'] },
  { para: '/meu-ponto', rotulo: 'Meu ponto', icone: Fingerprint, perfis: ['ADMIN', 'GESTOR', 'COLABORADOR'] },
  { para: '/minhas-solicitacoes', rotulo: 'Minhas solicitações', icone: ClipboardList, perfis: ['ADMIN', 'GESTOR', 'COLABORADOR'], vinculado: true },
  { para: '/meus-espelhos', rotulo: 'Meus espelhos', icone: FileSignature, perfis: ['ADMIN', 'GESTOR', 'COLABORADOR'], vinculado: true },
  { para: '/minha-conta', rotulo: 'Minha conta', icone: UserCircle, perfis: ['ADMIN', 'GESTOR', 'COLABORADOR'] },
];

export function Layout() {
  const { sessao, sair } = useAuth();
  const [aberto, setAberto] = useState(false);
  const itens = MENU.filter((i) => i.perfis.includes(sessao!.usuario.perfil) && (!('vinculado' in i) || !!sessao!.usuario.colaboradorId));

  return (
    <div className="flex min-h-screen">
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col print:hidden bg-marinho px-4 py-6 text-white transition-transform lg:static lg:translate-x-0 ${aberto ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="mb-8 flex items-center justify-between px-2">
          <Logo claro />
          <div className="hidden lg:block">
            <Avisos claro />
          </div>
          <button className="lg:hidden" onClick={() => setAberto(false)} aria-label="Fechar menu">
            <X size={20} />
          </button>
        </div>
        <nav className="flex-1 space-y-1">
          {itens.map(({ para, rotulo, icone: Icone }) => (
            <NavLink
              key={para}
              to={para}
              end={para === '/'}
              onClick={() => setAberto(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-genck px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-genck-600 text-white' : 'text-white/70 hover:bg-white/5 hover:text-white'}`
              }
            >
              <Icone size={18} />
              {rotulo}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/10 pt-4">
          <div className="px-3 text-sm font-medium">{sessao!.usuario.nome}</div>
          <div className="px-3 text-xs text-white/50">{sessao!.usuario.email}</div>
          <button onClick={() => sair()} className="mt-3 flex w-full items-center gap-3 rounded-genck px-3 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white">
            <LogOut size={18} /> Sair
          </button>
        </div>
      </aside>
      {aberto && <div className="fixed inset-0 z-30 bg-marinho/50 lg:hidden" onClick={() => setAberto(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-borda bg-white px-4 py-3 lg:hidden print:hidden">
          <button onClick={() => setAberto(true)} aria-label="Abrir menu">
            <Menu size={22} />
          </button>
          <Logo />
          <div className="ml-auto">
            <Avisos />
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-8 print:p-0">
          <Outlet />
        </main>
        <footer className="px-8 pb-6 text-xs text-texto-suave print:hidden">Genck Soluções · Tecnologia que impulsiona negócios</footer>
      </div>
    </div>
  );
}
