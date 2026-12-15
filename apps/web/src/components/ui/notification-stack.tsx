// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: 2026 Suraj Maurya
//
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

'use client';

// From easyui.site (NotificationStack). Changed for Gasho: the list is controlled by the caller
// (notifications / onDismiss / onSelect / onDismissAll), the demo "Simulate" button is removed, labels are Japanese,
// and the cards' padding is less (the stack sits in a home tile, which has padding of its own).

import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, X, Bell } from 'lucide-react';
import { cn } from '../../lib/utils';
import { motionTransitions } from '../../lib/motion-tokens';

/** How far the pointer moves before framer-motion starts a drag (its pan session's distanceThreshold). */
const DRAG_DISTANCE = 3;

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  type?: 'success' | 'info' | 'warning';
  time?: string;
}

export interface NotificationStackProps {
  notifications: NotificationItem[];
  onDismiss?: (id: string) => void;
  onSelect?: (id: string) => void;
  /** Reads every notification listed at once; without it, the heading has no button for that. */
  onDismissAll?: () => void;
  title?: string;
  emptyText?: string;
  className?: string;
  maxVisible?: number;
}

export const NotificationStack: React.FC<NotificationStackProps> = ({
  notifications,
  onDismiss,
  onSelect,
  onDismissAll,
  title = '通知',
  emptyText = '新しい通知はありません',
  className,
  maxVisible = 3,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  // Where a body was pressed. framer-motion calls onDragStart and onDragEnd a frame later, after the click that ends
  // a mouse drag, so that click is told from a press by how far it is from here.
  const pressedAt = useRef<{ x: number; y: number } | null>(null);

  const getIcon = (type?: 'success' | 'info' | 'warning') => {
    switch (type) {
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-white" />;
      case 'warning':
        return <AlertCircle className="w-4 h-4 text-amber-400" />;
      default:
        return <Info className="w-4 h-4 text-neutral-200" />;
    }
  };

  const visible = notifications.slice(0, isExpanded ? notifications.length : maxVisible);

  return (
    <div className={cn('flex flex-col gap-3 w-full select-none', className)}>
      <div className="flex items-center justify-between px-2">
        <div className="flex items-center gap-2 text-xs font-medium text-neutral-400">
          <Bell className="w-3.5 h-3.5 text-neutral-600" />
          <span>
            {title}（{notifications.length}）
          </span>
        </div>
        <div className="flex items-center gap-3">
          {onDismissAll && notifications.length > 0 && (
            <button
              onClick={onDismissAll}
              className="text-[11px] text-neutral-500 hover:text-neutral-400 transition-colors cursor-pointer"
            >
              すべて既読
            </button>
          )}
          {notifications.length > 1 && (
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="text-[11px] text-neutral-500 hover:text-neutral-400 transition-colors cursor-pointer"
            >
              {isExpanded ? '重ねる' : 'すべて表示'}
            </button>
          )}
        </div>
      </div>

      <div
        className="relative"
        style={{ minHeight: notifications.length === 0 ? undefined : isExpanded ? undefined : 70 + Math.min(notifications.length, maxVisible) * 12 }}
      >
        <AnimatePresence mode="popLayout">
          {notifications.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-6 text-center rounded-xl border border-neutral-800 bg-surface text-xs text-neutral-500"
            >
              {emptyText}
            </motion.div>
          ) : (
            visible.map((item, index) => {
              const offset = index * 12;
              const scale = 1 - index * 0.04;
              const zIndex = notifications.length - index;

              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: -20, scale: 0.95 }}
                  animate={{
                    opacity: 1,
                    y: isExpanded ? 0 : offset,
                    scale: isExpanded ? 1 : scale,
                    zIndex,
                  }}
                  exit={{ opacity: 0, x: 80, scale: 0.9 }}
                  transition={motionTransitions.springResponsive}
                  drag="x"
                  dragConstraints={{ left: 0, right: 100 }}
                  onDragEnd={(_, info) => {
                    if (info.offset.x > 60) onDismiss?.(item.id);
                  }}
                  style={{
                    position: isExpanded ? 'relative' : 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    marginBottom: isExpanded ? 8 : 0,
                  }}
                  className="rounded-xl border border-neutral-800 bg-surface p-3 shadow-md cursor-grab active:cursor-grabbing hover:border-neutral-700 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className="flex items-start gap-2.5 min-w-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                      onPointerDown={(e) => {
                        pressedAt.current = { x: e.clientX, y: e.clientY };
                      }}
                      onClick={(e) => {
                        const p = pressedAt.current;
                        pressedAt.current = null;
                        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) >= DRAG_DISTANCE) return;
                        onSelect?.(item.id);
                      }}
                      role={onSelect ? 'button' : undefined}
                      // Reached with Tab and pressed with Enter or Space, as a button is (it holds a heading).
                      tabIndex={onSelect ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (!onSelect || e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                        e.preventDefault();
                        onSelect(item.id);
                      }}
                    >
                      <div className="mt-0.5 shrink-0">{getIcon(item.type)}</div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs font-semibold text-neutral-50 truncate">{item.title}</h4>
                          <span className="text-[10px] text-neutral-500 shrink-0">{item.time}</span>
                        </div>
                        {item.description && (
                          <p className="text-[11px] text-neutral-400 mt-0.5 leading-snug line-clamp-2 break-all">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>
                    {onDismiss && (
                      <button
                        onClick={() => onDismiss(item.id)}
                        className="text-neutral-600 hover:text-neutral-50 p-0.5 rounded transition-colors cursor-pointer shrink-0"
                        aria-label="既読にする"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
