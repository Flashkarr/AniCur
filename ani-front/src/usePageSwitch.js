import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

const LEAVE_MS = 1000;

export function usePageSwitch() {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(null);
  const timer = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const go = useCallback((to, who = "page") => {
    if (timer.current) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setLeaving(who);
    timer.current = setTimeout(() => navigate(to), reduce ? 0 : LEAVE_MS);
  }, [navigate]);

  return { leaving, go };
}

export const plainClick = (e) => e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
