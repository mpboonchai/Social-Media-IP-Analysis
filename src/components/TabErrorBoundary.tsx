"use client";

import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface Props {
  tabName?: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class TabErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "เกิดข้อผิดพลาดในการแสดงผลหน้านี้",
    };
  }

  componentDidCatch(error: Error) {
    console.error(`[TabErrorBoundary:${this.props.tabName || "tab"}]`, error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl bg-[#071638] border border-rose-500/50 p-6 text-center space-y-3 my-4">
          <div className="w-12 h-12 rounded-full bg-rose-950/70 border border-rose-400/50 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6 text-rose-400" />
          </div>
          <h3 className="text-base font-bold text-rose-200">
            ไม่สามารถแสดงแท็บ {this.props.tabName || "นี้"} ได้ชั่วคราว
          </h3>
          <p className="text-xs text-slate-300 max-w-lg mx-auto font-mono break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" /> ลองโหลดใหม่
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
