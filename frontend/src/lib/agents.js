import {
  Brain,
  UsersThree,
  CalendarCheck,
  AirplaneTilt,
  Wallet,
  Briefcase,
  BookOpenText,
} from '@phosphor-icons/react';

/**
 * Visual identity for each agent in the multi-agent system. Keys match the
 * `agent` field the backend sends in SSE events and returns from /ai/status.
 */
export const AGENTS = {
  supervisor: {
    name: 'Orchestrator',
    role: 'Plans the request and delegates to specialists',
    icon: Brain,
    hue: 'violet',
    ring: 'ring-accent-violet/40',
    text: 'text-accent-violet',
    bg: 'bg-accent-violet/10',
    glow: 'shadow-[0_0_40px_-8px_rgba(14,165,233,0.55)]',
  },
  people: {
    name: 'People Agent',
    role: 'Directory, org structure, departments, reviews',
    icon: UsersThree,
    hue: 'indigo',
    ring: 'ring-accent-indigo/40',
    text: 'text-accent-indigo',
    bg: 'bg-accent-indigo/10',
    glow: 'shadow-[0_0_40px_-8px_rgba(129,140,248,0.55)]',
  },
  attendance: {
    name: 'Attendance Agent',
    role: 'Presence, check-ins, attendance analytics',
    icon: CalendarCheck,
    hue: 'emerald',
    ring: 'ring-accent-emerald/40',
    text: 'text-accent-emerald',
    bg: 'bg-accent-emerald/10',
    glow: 'shadow-[0_0_40px_-8px_rgba(52,211,153,0.5)]',
  },
  leave: {
    name: 'Leave Agent',
    role: 'Balances, requests, approvals, holidays',
    icon: AirplaneTilt,
    hue: 'cyan',
    ring: 'ring-accent-cyan/40',
    text: 'text-accent-cyan',
    bg: 'bg-accent-cyan/10',
    glow: 'shadow-[0_0_40px_-8px_rgba(103,232,249,0.5)]',
  },
  payroll: {
    name: 'Payroll Agent',
    role: 'Payslips, salary breakdowns, payroll runs',
    icon: Wallet,
    hue: 'amber',
    ring: 'ring-accent-amber/40',
    text: 'text-accent-amber',
    bg: 'bg-accent-amber/10',
    glow: 'shadow-[0_0_40px_-8px_rgba(251,191,36,0.45)]',
  },
  recruitment: {
    name: 'Recruitment Agent',
    role: 'Openings, candidates, hiring pipeline',
    icon: Briefcase,
    hue: 'rose',
    ring: 'ring-accent-rose/40',
    text: 'text-accent-rose',
    bg: 'bg-accent-rose/10',
    glow: 'shadow-[0_0_40px_-8px_rgba(251,113,133,0.45)]',
  },
  knowledge: {
    name: 'Policy Agent (RAG)',
    role: 'Answers from your uploaded HR documents with citations',
    icon: BookOpenText,
    hue: 'violet',
    ring: 'ring-cyan-300/40',
    text: 'text-lime-700',
    bg: 'bg-lime-500/10',
    glow: 'shadow-[0_0_40px_-8px_rgba(45,212,191,0.5)]',
  },
};

export const agentMeta = (key) =>
  AGENTS[key] || {
    name: key,
    role: '',
    icon: Brain,
    ring: 'ring-slate-900/20',
    text: 'text-zinc-300',
    bg: 'bg-slate-900/5',
    glow: '',
  };

export const SUGGESTED_PROMPTS = [
  'Who is on leave this week and which teams are short-staffed?',
  'What is our work-from-home policy?',
  'Show attendance rate by department for the last 30 days',
  'How many candidates are in the interview stage for each opening?',
  'What is my remaining leave balance?',
  'Summarise last month’s payroll run',
];
