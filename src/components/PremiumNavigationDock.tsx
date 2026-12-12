import "./PremiumNavigationDock.css";
import React from "react";
import { m as motion, useReducedMotion } from "framer-motion";
import { Compass, UserCheck, Briefcase, GraduationCap, ShieldCheck } from "lucide-react";

export interface NavItemConfig {
  id: string;
  label: string;
  shortLabel?: string;
  icon?: React.ComponentType<{ className?: string; size?: number }>;
  ariaLabel?: string;
}

interface PremiumNavigationDockProps {
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  items?: NavItemConfig[];
  isLight?: boolean;
  className?: string;
  showIcons?: boolean;
}

const DEFAULT_ICONS: Record<string, React.ComponentType<{ className?: string; size?: number }>> = {
  landing: Compass,
  login: UserCheck,
  client: Briefcase,
  expert: GraduationCap,
  owner: ShieldCheck,
};

const DEFAULT_ITEMS: NavItemConfig[] = [
  {
    id: "landing",
    label: "Landing Page",
    shortLabel: "Landing",
    icon: Compass,
    ariaLabel: "Navigate to Landing Page",
  },
  {
    id: "login",
    label: "Sign In / Register",
    shortLabel: "Sign In",
    icon: UserCheck,
    ariaLabel: "Sign In or Register an Account",
  },
  {
    id: "client",
    label: "Client Portal",
    shortLabel: "Client",
    icon: Briefcase,
    ariaLabel: "Navigate to Client Advisory Portal",
  },
  {
    id: "expert",
    label: "Expert Portal",
    shortLabel: "Expert",
    icon: GraduationCap,
    ariaLabel: "Navigate to Senior Expert Executive Portal",
  },
];

export const PremiumNavigationDock: React.FC<PremiumNavigationDockProps> = ({
  activeTab, onSelectTab, items = DEFAULT_ITEMS, isLight = false, className = "", showIcons = true,
}) => {
  const reduceMotion = useReducedMotion();
  return (
    <nav aria-label="Main navigation" className={`mentora-switcher ${isLight ? "is-light" : ""} ${className}`}>
      {items.map(item => {
        const active = item.id === activeTab;
        const Icon = item.icon || DEFAULT_ICONS[item.id];
        return (
          <button type="button" key={item.id} aria-current={active ? "page" : undefined}
            aria-label={item.label} title={item.label} onClick={() => onSelectTab(item.id)}>
            {active && <motion.span aria-hidden="true" className="switcher-indicator"
              layoutId="premium-dock-active-pill"
              transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 30 }} />}
            {showIcons && Icon && <Icon size={18} />}
            <span className="switcher-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
