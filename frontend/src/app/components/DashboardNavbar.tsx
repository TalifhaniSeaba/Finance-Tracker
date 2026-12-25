"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";
import { getCurrentUser } from "../services/authServices";

type NavIcon = "grid" | "arrow" | "chart" | "wallet" | "target" | "file" | "menu" | "close" | "help" | "more" | "settings" | "logout" | "bell" | "shield";

function NavIcon({ name }: { name: NavIcon }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    arrow: <><path d="M7 17 17 7" /><path d="M8 7h9v9" /></>,
    chart: <><path d="M4 19V5" /><path d="M4 19h16" /><path d="m7 15 3-4 3 2 5-7" /></>,
    wallet: <><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H19v14H6.5A2.5 2.5 0 0 1 4 16.5z" /><path d="M4 8h15" /></>,
    target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="1" fill="currentColor" /></>,
    file: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.3 2.3 0 1 1 3.7 1.8c-.9.7-1.5 1-1.5 2.2M12 16.5h.01" /></>,
    more: <><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2H12v-.2a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L7.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H5.8v-2.6H6a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2h2.6v.2a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2V14H21a1.7 1.7 0 0 0-1.6 1Z" /></>,
    logout: <><path d="M10 17l5-5-5-5" /><path d="M15 12H3" /><path d="M14 3h7v18h-7" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" /><path d="m9 12 2 2 4-4" /></>,
  };
  return <svg {...common}>{paths[name]}</svg>;
}

const items: { label: string; icon: NavIcon; href?: string; disabled?: boolean }[] = [
  { label: "Overview", icon: "grid", href: "/dashboard" },
  { label: "Transactions", icon: "arrow", href: "/transactions" },
  { label: "Analytics", icon: "chart", href: "/analytics" },
  { label: "Budgets", icon: "wallet", href: "/budget" },
  { label: "Savings goals", icon: "target", href: "/savinggoals" }
  
];

export default function DashboardNavbar() {
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [accountNotifications] = useState(() => {
    try { return (JSON.parse(window.localStorage.getItem("finats:settings") ?? "{}") as { notifications?: boolean }).notifications ?? true; }
    catch { return true; }
  });
  const [goalReminders] = useState(() => {
    try { return (JSON.parse(window.localStorage.getItem("finats:settings") ?? "{}") as { goalReminders?: boolean }).goalReminders ?? true; }
    catch { return true; }
  });
  const [name, setName] = useState("Personal account");
  const [email, setEmail] = useState("Manual tracking");
  const [isAdmin, setIsAdmin] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    getCurrentUser()
      .then(({ user }) => {
        const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ");
        if (fullName) setName(fullName);
        if (user.email) setEmail(user.email);
        setIsAdmin(user.role === "admin");
      })
      .catch(() => undefined);
  }, []);

  const logout = async () => {
    await supabase.auth.signOut().catch(() => undefined);
    try { window.localStorage.removeItem("access_token"); } catch { /* storage blocked */ }
    router.push("/login");
  };

  return <>
    <aside className={`dashboard-sidebar ${open ? "dashboard-sidebar--open" : ""}`}>
      <div className="dashboard-sidebar__top"><Link className="brand dashboard-brand" href="/"><span className="brand-mark" aria-hidden="true"><span /><span /><span /></span><span>FINATS</span></Link><button className="dashboard-mobile-close" type="button" aria-label="Close navigation" onClick={() => setOpen(false)}><NavIcon name="close" /></button></div>
      <nav className="dashboard-nav" aria-label="Dashboard navigation"><p className="dashboard-nav__label">Workspace</p>{items.map((item) => { const active = item.href ? pathname === item.href : false; const content = <><NavIcon name={item.icon} /><span>{item.label}</span>{item.disabled && <span className="dashboard-nav__soon">Soon</span>}</>; return item.disabled ? <span className="dashboard-nav__item is-disabled" aria-disabled="true" key={item.label}>{content}</span> : <Link className={`dashboard-nav__item ${active ? "is-active" : ""}`} href={item.href ?? "/dashboard"} key={item.label} onClick={() => setOpen(false)}>{content}</Link>; })}{isAdmin && <><p className="dashboard-nav__label dashboard-nav__label--admin">Administration</p><Link className={`dashboard-nav__item ${pathname.startsWith("/admin") ? "is-active" : ""}`} href="/admin" onClick={() => setOpen(false)}><NavIcon name="shield" /><span>Admin console</span></Link></>}</nav>
      <div className="dashboard-sidebar__bottom">
        <Link className="dashboard-help" href="/help"><span className="dashboard-help__mark"><NavIcon name="help" /></span><span><b>Need a hand?</b><small>Explore the guide</small></span><NavIcon name="arrow" /></Link>
        <div className="dashboard-profile-wrap">
          <div className="dashboard-profile-row">
            <Link className="dashboard-profile" href="/settings#profile" onClick={() => setOpen(false)}>
              <span className="dashboard-avatar">{name === "Personal account" ? "U" : name.slice(0, 1).toUpperCase()}</span>
              <span><b>{name}</b><small>{email}</small></span>
            </Link>
            <button className="dashboard-profile-bell" type="button" aria-label="Open notifications" onClick={() => setNotificationsOpen(true)}><NavIcon name="bell" /></button>
            <button className="dashboard-profile-more" type="button" aria-label="Open profile menu" aria-haspopup="menu" aria-expanded={profileOpen} onClick={() => setProfileOpen(v => !v)}><NavIcon name="more" /></button>
          </div>
          {profileOpen && (
            <div className="dashboard-profile-menu" role="menu">
              <Link href="/settings" role="menuitem" onClick={() => setProfileOpen(false)}><NavIcon name="settings" /> Settings</Link>
              <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); setNotificationsOpen(true); }}><NavIcon name="bell" /> Notifications</button>
              <button type="button" role="menuitem" onClick={logout}><NavIcon name="logout" /> Log out</button>
            </div>
          )}
        </div>
      </div>
    </aside>
    {open && <button className="dashboard-sidebar-scrim" type="button" aria-label="Close navigation" onClick={() => setOpen(false)} />}
    <button className="dashboard-menu-button dashboard-menu-button--floating" type="button" aria-label="Open navigation" onClick={() => setOpen(true)}><NavIcon name="menu" /></button>
    {notificationsOpen && (
      <div className="notification-backdrop" role="presentation" onMouseDown={() => setNotificationsOpen(false)}>
        <section className="notification-modal" role="dialog" aria-modal="true" aria-labelledby="notifications-title" onMouseDown={(e) => e.stopPropagation()}>
          <header>
            <div><p className="dashboard-kicker">Updates</p><h2 id="notifications-title">Notifications</h2></div>
            <button type="button" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}>×</button>
          </header>
          <div className="notification-list">
            {accountNotifications ? (
              <div className="notification-item"><span className="notification-dot" /><div><b>Account notifications are enabled</b><p>Statement imports, budget updates, and security alerts will appear here.</p></div></div>
            ) : (
              <div className="notification-item is-muted"><span className="notification-dot" /><div><b>Account notifications are paused</b><p>You can enable them again in Settings.</p></div></div>
            )}
            {goalReminders ? (
              <div className="notification-item"><span className="notification-dot" /><div><b>Savings reminders are enabled</b><p>Milestone and contribution reminders are available on active goals.</p></div></div>
            ) : (
              <div className="notification-item is-muted"><span className="notification-dot" /><div><b>Savings reminders are paused</b><p>Enable reminders in Settings to restore goal updates.</p></div></div>
            )}
          </div>
          <div className="notification-actions">
            <Link className="button" href="/settings#notifications" onClick={() => setNotificationsOpen(false)}>Notification settings</Link>
            <button className="button button--primary" type="button" onClick={() => setNotificationsOpen(false)}>Done</button>
          </div>
        </section>
      </div>
    )}
  </>;
}
