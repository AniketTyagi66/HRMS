import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  SquaresFour,
  Sparkle,
  ChatCircleDots,
  Graph,
  BookOpenText,
  UsersThree,
  Buildings,
  CalendarCheck,
  AirplaneTilt,
  Wallet,
  Briefcase,
  ChartLineUp,
  Megaphone,
  SignOut,
  MagnifyingGlass,
  Command,
  Plugs,
  CalendarPlus,
} from '@phosphor-icons/react';
import { useAuth } from '../../lib/auth';
import { cn, titleCase } from '../../lib/utils';
import { Avatar, EASE } from '../ui';
import CopilotDrawer from '../ai/CopilotDrawer';

const NAV = [
  {
    group: 'Intelligence',
    items: [
      { to: '/', label: 'Command Center', icon: SquaresFour, end: true },
      { to: '/assistant', label: 'AI Assistant', icon: Sparkle, badge: 'AI' },
      { to: '/quick-chat', label: 'Quick Chat', icon: ChatCircleDots, badge: 'LLM' },
      { to: '/agents', label: 'Agent Network', icon: Graph },
      { to: '/knowledge', label: 'Knowledge Base', icon: BookOpenText, badge: 'RAG' },
      { to: '/mcp', label: 'MCP Playground', icon: Plugs, badge: 'MCP' },
    ],
  },
  {
    group: 'Workforce',
    items: [
      { to: '/people', label: 'People', icon: UsersThree },
      { to: '/departments', label: 'Departments', icon: Buildings },
      { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/leave', label: 'Leave', icon: AirplaneTilt },
    ],
  },
  {
    group: 'Operations',
    items: [
      { to: '/payroll', label: 'Payroll', icon: Wallet },
      { to: '/recruitment', label: 'Recruitment', icon: Briefcase, hr: true },
      { to: '/performance', label: 'Performance', icon: ChartLineUp },
      { to: '/announcements', label: 'Announcements', icon: Megaphone },
      { to: '/meetings', label: 'Meetings', icon: CalendarPlus, badge: 'MCP', manager: true },
    ],
  },
];

function Brand() {
  return (
    <div className="flex items-center gap-3 px-2">
      <div className="relative h-9 w-9">
        <div className="absolute inset-0 rounded-xl bg-aurora opacity-80 blur-md" />
        <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-ink-900 ring-1 ring-slate-900/10">
          <div className="h-3.5 w-3.5 rounded-full border-[1.5px] border-accent-violet">
            <div className="m-[3px] h-1 w-1 rounded-full bg-accent-emerald" />
          </div>
        </div>
      </div>
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight text-zinc-50">Nexus</div>
        <div className="text-[10px] uppercase tracking-[0.22em] text-zinc-500">HR Intelligence</div>
      </div>
    </div>
  );
}

function SidebarContent({ onNavigate }) {
  const { user, logout, isHR, isManager } = useAuth();
  return (
    <div className="flex h-full flex-col">
      <div className="pb-6 pt-2">
        <Brand />
      </div>
      <nav className="-mx-1 flex-1 space-y-6 overflow-y-auto px-1">
        {NAV.map((g) => (
          <div key={g.group}>
            <div className="mb-2 px-3 text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-600">
              {g.group}
            </div>
            <ul className="space-y-0.5">
              {g.items
                .filter((i) => (!i.hr || isHR) && (!i.manager || isManager))
                .map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          'group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-colors duration-300 ease-fluid',
                          isActive ? 'text-zinc-50' : 'text-zinc-400 hover:text-zinc-100',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <motion.span
                              layoutId="nav-active"
                              className="absolute inset-0 rounded-xl bg-gradient-to-r from-sky-500/50 via-cyan-500/25 to-cyan-500/5 shadow-[0_8px_24px_-12px_rgba(14,165,233,0.7)] ring-1 ring-sky-300/25"
                              transition={{ duration: 0.5, ease: EASE }}
                            />
                          )}
                          <item.icon
                            size={18}
                            weight={isActive ? 'regular' : 'light'}
                            className={cn('relative shrink-0', isActive && 'text-sky-200')}
                          />
                          <span className="relative flex-1">{item.label}</span>
                          {item.badge && (
                            <span className="relative rounded-full bg-aurora px-1.5 py-px text-[9px] font-semibold tracking-wider text-white shadow-[0_4px_12px_-4px_rgba(14,165,233,0.7)]">
                              {item.badge}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-4 rounded-2xl bg-slate-900/[0.03] p-2 ring-1 ring-slate-900/[0.06]">
        <div className="flex items-center gap-3 p-1">
          <Avatar name={user?.full_name || user?.email} size={34} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-zinc-100">
              {user?.full_name || user?.email}
            </div>
            <div className="truncate text-[11px] text-zinc-500">
              {titleCase(user?.role)}
              {user?.designation ? ` · ${user.designation}` : ''}
            </div>
          </div>
          <button
            onClick={logout}
            aria-label="Sign out"
            title="Sign out"
            className="grid h-8 w-8 place-items-center rounded-full text-zinc-500 transition-colors duration-300 ease-fluid hover:bg-slate-900/[0.06] hover:text-zinc-100"
          >
            <SignOut size={16} weight="light" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Hamburger({ open, onClick }) {
  return (
    <button
      onClick={onClick}
      aria-label={open ? 'Close menu' : 'Open menu'}
      className="relative grid h-10 w-10 place-items-center rounded-full bg-slate-900/[0.05] ring-1 ring-slate-900/[0.08] lg:hidden"
    >
      <span
        className={cn(
          'absolute h-px w-4 bg-zinc-200 transition-transform duration-500 ease-fluid',
          open ? 'rotate-45' : '-translate-y-[3px]',
        )}
      />
      <span
        className={cn(
          'absolute h-px w-4 bg-zinc-200 transition-transform duration-500 ease-fluid',
          open ? '-rotate-45' : 'translate-y-[3px]',
        )}
      />
    </button>
  );
}

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const onAssistantPage = location.pathname.startsWith('/assistant');

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (onAssistantPage) return;
        setCopilotOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onAssistantPage]);

  useEffect(() => setCopilotOpen(false), [location.pathname]);

  return (
    <div className="grain relative min-h-[100dvh]">
      {/* ambient mesh */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-40 -top-40 h-[520px] w-[520px] animate-orb-drift rounded-full bg-sky-600/[0.28] blur-[130px]" />
        <div
          className="absolute -right-32 top-1/3 h-[460px] w-[460px] animate-orb-drift rounded-full bg-cyan-500/[0.16] blur-[130px]"
          style={{ animationDelay: '-6s' }}
        />
        <div
          className="absolute bottom-[-200px] left-1/3 h-[420px] w-[420px] animate-orb-drift rounded-full bg-cyan-400/[0.14] blur-[130px]"
          style={{ animationDelay: '-12s' }}
        />
      </div>

      {/* desktop sidebar: floating glass panel */}
      <aside className="fixed inset-y-3 left-3 z-20 hidden w-[256px] lg:block">
        <div className="glass h-full rounded-[1.75rem] p-4 ring-1 ring-slate-900/[0.06]">
          <SidebarContent />
        </div>
      </aside>

      {/* mobile sidebar overlay */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            className="fixed inset-0 z-30 lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
          >
            <div className="absolute inset-0 bg-slate-900/25 backdrop-blur-3xl" onClick={() => setMobileOpen(false)} />
            <motion.div
              className="absolute inset-y-3 left-3 w-[min(300px,calc(100vw-24px))] rounded-[1.75rem] bg-ink-900 p-4 ring-1 ring-slate-900/[0.08]"
              initial={{ x: -40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -40, opacity: 0 }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              <SidebarContent onNavigate={() => setMobileOpen(false)} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative z-10 lg:pl-[272px]">
        {/* floating command bar */}
        <header className="sticky top-0 z-20 px-4 pt-3 sm:px-6 lg:px-8">
          <div className="glass mx-auto flex max-w-[1400px] items-center gap-3 rounded-full py-1.5 pl-2 pr-1.5 ring-1 ring-slate-900/[0.06] lg:pl-1.5">
            <div className="lg:hidden">
              <Hamburger open={mobileOpen} onClick={() => setMobileOpen((o) => !o)} />
            </div>
            <button
              onClick={() => (onAssistantPage ? null : setCopilotOpen(true))}
              className="group flex h-10 min-w-0 flex-1 items-center gap-3 rounded-full px-4 text-left text-sm text-zinc-500 transition-colors duration-300 ease-fluid hover:bg-slate-900/[0.03] hover:text-zinc-300"
            >
              <MagnifyingGlass size={16} weight="light" />
              <span className="flex-1 truncate">Ask Nexus anything — policies, people, payroll…</span>
              <span className="hidden items-center gap-1 rounded-md bg-slate-900/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 ring-1 ring-slate-900/[0.06] sm:flex">
                <Command size={10} /> K
              </span>
            </button>
            <button
              onClick={() => navigate('/assistant')}
              className="group hidden h-10 items-center gap-2 rounded-full bg-aurora-animated animate-gradient-pan pl-4 pr-1.5 text-sm font-medium text-white shadow-[0_10px_34px_-10px_rgba(14,165,233,0.8)] transition-all duration-500 ease-fluid hover:brightness-110 active:scale-[0.97] sm:flex"
            >
              Open Assistant
              <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-900/20 transition-transform duration-500 ease-fluid group-hover:-translate-y-px group-hover:translate-x-0.5">
                <Sparkle size={14} weight="fill" />
              </span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[1400px] px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:px-8">
          <Outlet />
        </main>
      </div>

      <CopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
    </div>
  );
}
