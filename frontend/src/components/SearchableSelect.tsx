import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
  searchText?: string;
  badge?: string;
}

interface SearchableSelectProps {
  value: string;
  options: SearchableOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyOptionLabel?: string;
  specialOptions?: Array<{ value: string; label: string; sublabel?: string }>;
  className?: string;
  buttonClassName?: string;
  maxVisible?: number;
}

export default function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  searchPlaceholder = 'Search by name, code, size...',
  emptyOptionLabel,
  specialOptions = [],
  className = '',
  buttonClassName = '',
  maxVisible = 120,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 280,
  });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function updateCoords() {
    if (!rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 280);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 280 && rect.top > spaceBelow;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    setCoords({
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
      left,
      width: menuWidth,
    });
  }

  useEffect(() => {
    if (!open) return;
    updateCoords();
    setTimeout(() => inputRef.current?.focus(), 10);

    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    function handleScrollOrResize(e: Event) {
      if (e.type === 'scroll' && menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      updateCoords();
    }

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const selectedOption = useMemo(() => {
    const special = specialOptions.find((o) => o.value === value);
    if (special) return special;
    return options.find((o) => o.value === value) || null;
  }, [options, specialOptions, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const tokens = q.split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const hay = `${o.label} ${o.sublabel || ''} ${o.searchText || ''} ${o.badge || ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [options, query]);

  const visible = filtered.slice(0, maxVisible);

  function choose(val: string) {
    onChange(val);
    setOpen(false);
    setQuery('');
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left border border-slate-300 rounded-lg bg-white text-sm hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer ${buttonClassName}`}
      >
        <span className={`truncate ${selectedOption ? 'text-slate-900 font-medium' : 'text-slate-500'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value && emptyOptionLabel !== undefined && (
            <span
              role="button"
              tabIndex={-1}
              title="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                choose('');
              }}
              className="p-0.5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown className="w-4 h-4 text-slate-400" />
        </span>
      </button>

      {open && (
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: coords.top,
            bottom: coords.bottom,
            left: coords.left,
            width: coords.width,
            zIndex: 80,
          }}
          className="bg-white border border-slate-300 rounded-xl shadow-2xl overflow-hidden"
        >
          <div className="p-2 border-b border-slate-200 bg-slate-50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && visible.length > 0) {
                    e.preventDefault();
                    choose(visible[0].value);
                  }
                }}
                placeholder={searchPlaceholder}
                className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {emptyOptionLabel !== undefined && (
              <button
                type="button"
                onClick={() => choose('')}
                className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center justify-between cursor-pointer ${
                  value === '' ? 'bg-blue-50/70 text-blue-800 font-semibold' : 'text-slate-600'
                }`}
              >
                <span>{emptyOptionLabel}</span>
                {value === '' && <Check className="w-3.5 h-3.5 text-blue-700" />}
              </button>
            )}

            {specialOptions.map((sp) => (
              <button
                type="button"
                key={sp.value}
                onClick={() => choose(sp.value)}
                className={`w-full text-left px-3 py-2 text-xs hover:bg-blue-50 flex items-center justify-between cursor-pointer ${
                  value === sp.value ? 'bg-blue-50 text-blue-800 font-semibold' : 'text-blue-700 font-medium'
                }`}
              >
                <div>
                  <div>{sp.label}</div>
                  {sp.sublabel && <div className="text-[10px] text-slate-500">{sp.sublabel}</div>}
                </div>
                {value === sp.value && <Check className="w-3.5 h-3.5 text-blue-700" />}
              </button>
            ))}

            {visible.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  type="button"
                  key={opt.value}
                  onClick={() => choose(opt.value)}
                  className={`w-full text-left px-3 py-2 text-xs hover:bg-blue-50/80 flex items-center justify-between gap-2 cursor-pointer ${
                    active ? 'bg-blue-50 text-navy-900 font-semibold' : 'text-slate-800'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{opt.label}</div>
                    {opt.sublabel && <div className="text-[11px] text-slate-500 truncate">{opt.sublabel}</div>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {opt.badge && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                        {opt.badge}
                      </span>
                    )}
                    {active && <Check className="w-3.5 h-3.5 text-blue-700" />}
                  </div>
                </button>
              );
            })}

            {visible.length === 0 && (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                No matching items found for &ldquo;{query}&rdquo;
              </div>
            )}

            {filtered.length > maxVisible && (
              <div className="px-3 py-1.5 text-center text-[10px] text-slate-400 bg-slate-50">
                Showing {maxVisible} of {filtered.length} matches — type more to narrow results
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
