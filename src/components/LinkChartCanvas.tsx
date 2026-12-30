"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Download,
  Sun,
  Moon,
  GitBranch,
  Network,
  Focus,
  RotateCcw,
  ExternalLink,
  FolderKanban,
  Phone,
  MapPin,
  X,
} from "lucide-react";
import type {
  AccessIpInfo,
  EntityClusterItem,
  KnownEntityDetail,
  SharedIpClusterItem,
  SharedIpv6SubnetItem,
} from "@/app/api/intelligence/cross-case/route";
import { downloadI2AnxFile } from "@/lib/i2-anx-export";

export type GraphNodeType = "case" | "account" | "ip" | "subnet" | "entity" | "access_ip";

export interface GraphNode {
  id: string;
  type: GraphNodeType;
  label: string;
  sublabel?: string;
  meta: {
    caseId?: string;
    platform?: string;
    isp?: string;
    country?: string;
    ip?: string;
    datetimes?: string[];
    phones?: string[];
    userIds?: string[];
    emails?: string[];
    addresses?: string[];
    eventCount?: number;
    caseCount?: number;
    accountCount?: number;
    letterNumbers?: string[];
  };
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  weight?: number;
  kind: "case_account" | "account_ip" | "ip_entity" | "entity_access" | "account_entity";
}

export type ChartScopeMode = "entities" | "ips" | "ipv6";
export type ChartLayoutMode = "hierarchy" | "force";

interface Props {
  sharedIps: SharedIpClusterItem[];
  sharedSubnets: SharedIpv6SubnetItem[];
  entities: EntityClusterItem[];
  search: string;
  crossCaseOnly: boolean;
  initialScope?: ChartScopeMode;
  initialFocusId?: string | null;
  onOpenCaseDossier?: (caseId: string) => void;
  onJumpToSearch?: (searchQuery: string) => void;
}

interface PositionedNode extends GraphNode {
  x: number;
  y: number;
}

const NODE_STYLE_DARK: Record<
  GraphNodeType,
  { fill: string; stroke: string; text: string; sub: string; badge: string; name: string }
> = {
  case: {
    fill: "#4c1d2a",
    stroke: "#f43f5e",
    text: "#ffe4e6",
    sub: "#fda4af",
    badge: "คดี (Case ID)",
    name: "เลขคดี",
  },
  account: {
    fill: "#3d2f0a",
    stroke: "#ffd000",
    text: "#fef9c3",
    sub: "#fde047",
    badge: "เพจ / บัญชีโซเชียล",
    name: "เพจ/บัญชี",
  },
  ip: {
    fill: "#0c2d57",
    stroke: "#38bdf8",
    text: "#e0f2fe",
    sub: "#7dd3fc",
    badge: "หมายเลข IP",
    name: "IP ไทย",
  },
  subnet: {
    fill: "#0d354d",
    stroke: "#22d3ee",
    text: "#cffafe",
    sub: "#67e8f9",
    badge: "เราเตอร์ IPv6 /64",
    name: "IPv6 /64",
  },
  entity: {
    fill: "#064e3b",
    stroke: "#34d399",
    text: "#d1fae5",
    sub: "#6ee7b7",
    badge: "ผู้จดทะเบียน (ISP)",
    name: "ตัวตนผู้จดทะเบียน",
  },
  access_ip: {
    fill: "#2e1065",
    stroke: "#a78bfa",
    text: "#ede9fe",
    sub: "#c4b5fd",
    badge: "Access IP ชั้นที่ 2",
    name: "Access IP ชั้นที่ 2",
  },
};

const NODE_STYLE_LIGHT: Record<
  GraphNodeType,
  { fill: string; stroke: string; text: string; sub: string; badge: string; name: string }
> = {
  case: {
    fill: "#fff1f2",
    stroke: "#e11d48",
    text: "#881337",
    sub: "#be123c",
    badge: "คดี (Case ID)",
    name: "เลขคดี",
  },
  account: {
    fill: "#fefce8",
    stroke: "#ca8a04",
    text: "#713f12",
    sub: "#a16207",
    badge: "เพจ / บัญชีโซเชียล",
    name: "เพจ/บัญชี",
  },
  ip: {
    fill: "#f0f9ff",
    stroke: "#0284c7",
    text: "#0c4a6e",
    sub: "#0369a1",
    badge: "หมายเลข IP",
    name: "IP ไทย",
  },
  subnet: {
    fill: "#ecfeff",
    stroke: "#0891b2",
    text: "#164e63",
    sub: "#0e7490",
    badge: "เราเตอร์ IPv6 /64",
    name: "IPv6 /64",
  },
  entity: {
    fill: "#ecfdf5",
    stroke: "#059669",
    text: "#064e3b",
    sub: "#047857",
    badge: "ผู้จดทะเบียน (ISP)",
    name: "ตัวตนผู้จดทะเบียน",
  },
  access_ip: {
    fill: "#f5f3ff",
    stroke: "#7c3aed",
    text: "#4c1d95",
    sub: "#6d28d9",
    badge: "Access IP ชั้นที่ 2",
    name: "Access IP ชั้นที่ 2",
  },
};

function truncate(s: string, max: number): string {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

function splitCases(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\s*\/\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Build GraphNodes + GraphEdges from Cross-Case data for the chosen scope.
 */
function buildGraphData(
  scope: ChartScopeMode,
  sharedIps: SharedIpClusterItem[],
  sharedSubnets: SharedIpv6SubnetItem[],
  entities: EntityClusterItem[],
  limitClusters: number,
  crossCaseOnly: boolean,
  search: string
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodeMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();

  const ensureNode = (n: GraphNode) => {
    const existing = nodeMap.get(n.id);
    if (!existing) {
      nodeMap.set(n.id, n);
    } else {
      // Merge richer meta if available
      existing.meta = {
        ...existing.meta,
        ...Object.fromEntries(
          Object.entries(n.meta).filter(([, v]) => v !== undefined && v !== "" && (!Array.isArray(v) || v.length > 0))
        ),
      };
      if (!existing.sublabel && n.sublabel) existing.sublabel = n.sublabel;
    }
  };

  const ensureEdge = (e: GraphEdge) => {
    if (e.source === e.target) return;
    const key = `${e.source}__${e.target}__${e.kind}`;
    const existing = edgeMap.get(key);
    if (!existing) {
      edgeMap.set(key, e);
    } else if (e.weight && (!existing.weight || e.weight > existing.weight)) {
      existing.weight = e.weight;
      if (e.label) existing.label = e.label;
    }
  };

  const addKnownEntities = (parentId: string, list: KnownEntityDetail[]) => {
    for (const ke of list) {
      const entId = `ent:${ke.cluster_key}`;
      ensureNode({
        id: entId,
        type: "entity",
        label: truncate(ke.display_name, 26),
        sublabel: ke.phones[0] || ke.user_ids[0] || "",
        meta: {
          phones: ke.phones,
          userIds: ke.user_ids,
          emails: ke.emails,
          addresses: ke.addresses,
        },
      });
      ensureEdge({
        id: `e:${parentId}->${entId}`,
        source: parentId,
        target: entId,
        label: "ผู้จดทะเบียน",
        kind: "ip_entity",
      });
      for (const aip of ke.access_ips) {
        const aipId = `aip:${aip.ip}`;
        ensureNode({
          id: aipId,
          type: "access_ip",
          label: aip.ip,
          sublabel: truncate(
            `${aip.isp}, ${aip.country}${aip.datetimes?.[0] ? ` · ${aip.datetimes[0]}` : ""}`,
            32
          ),
          meta: { ip: aip.ip, isp: aip.isp, country: aip.country, datetimes: aip.datetimes },
        });
        ensureEdge({
          id: `e:${entId}->${aipId}`,
          source: entId,
          target: aipId,
          label: "Access IP ชั้น 2",
          kind: "entity_access",
        });
      }
    }
  };

  const q = search.trim().toLowerCase();

  if (scope === "entities") {
    const filtered = entities
      .filter((e) => {
        if (crossCaseOnly && e.case_count < 2 && e.account_count < 2) return false;
        if (q) {
          const hit =
            e.display_name.toLowerCase().includes(q) ||
            e.phones.some((p) => p.toLowerCase().includes(q)) ||
            e.user_ids.some((u) => u.toLowerCase().includes(q)) ||
            e.case_ids.some((c) => c.toLowerCase().includes(q)) ||
            e.accounts.some((a) => a.account_name.toLowerCase().includes(q) || a.ip.toLowerCase().includes(q)) ||
            e.access_ip_details.some(
              (a) =>
                a.ip.toLowerCase().includes(q) ||
                a.isp.toLowerCase().includes(q) ||
                a.country.toLowerCase().includes(q)
            );
          if (!hit) return false;
        }
        return true;
      })
      .slice(0, limitClusters);

    for (const ent of filtered) {
      const entId = `ent:${ent.cluster_key}`;
      ensureNode({
        id: entId,
        type: "entity",
        label: truncate(ent.display_name, 26),
        sublabel: ent.phones[0] || ent.user_ids[0] || `${ent.event_count} IP`,
        meta: {
          phones: ent.phones,
          userIds: ent.user_ids,
          emails: ent.emails,
          addresses: ent.addresses,
          eventCount: ent.event_count,
          caseCount: ent.case_count,
          accountCount: ent.account_count,
          letterNumbers: ent.letter_numbers,
        },
      });

      // Access IPs (2nd tier)
      for (const aip of ent.access_ip_details) {
        const aipId = `aip:${aip.ip}`;
        ensureNode({
          id: aipId,
          type: "access_ip",
          label: aip.ip,
          sublabel: truncate(
            `${aip.isp}, ${aip.country}${aip.datetimes?.[0] ? ` · ${aip.datetimes[0]}` : ""}`,
            32
          ),
          meta: { ip: aip.ip, isp: aip.isp, country: aip.country, datetimes: aip.datetimes },
        });
        ensureEdge({
          id: `e:${entId}->${aipId}`,
          source: entId,
          target: aipId,
          label: "Access IP ชั้น 2",
          kind: "entity_access",
        });
      }

      // Deduplicate accounts & IPs linked to this entity
      const seenAccIp = new Set<string>();
      for (const acc of ent.accounts) {
        const accId = `acc:${acc.platform}:${acc.account_name}`;
        ensureNode({
          id: accId,
          type: "account",
          label: truncate(acc.account_name, 24),
          sublabel: acc.platform,
          meta: { platform: acc.platform },
        });

        if (acc.ip) {
          const ipId = `ip:${acc.ip}`;
          ensureNode({
            id: ipId,
            type: "ip",
            label: acc.ip,
            sublabel: truncate(acc.network || "ISP", 24),
            meta: { ip: acc.ip, isp: acc.network },
          });
          const pairKey = `${accId}|${ipId}`;
          if (!seenAccIp.has(pairKey)) {
            seenAccIp.add(pairKey);
            ensureEdge({
              id: `e:${accId}->${ipId}`,
              source: accId,
              target: ipId,
              label: "เชื่อมต่อ IP",
              kind: "account_ip",
            });
          }
          ensureEdge({
            id: `e:${ipId}->${entId}`,
            source: ipId,
            target: entId,
            label: "ผู้จดทะเบียน",
            kind: "ip_entity",
          });
        } else {
          ensureEdge({
            id: `e:${accId}->${entId}`,
            source: accId,
            target: entId,
            label: "ผู้จดทะเบียน",
            kind: "account_entity",
          });
        }

        const cIds = splitCases(acc.tpo_code || acc.inst_id).slice(0, 3);
        for (const cid of cIds) {
          const caseNodeId = `case:${cid}`;
          ensureNode({
            id: caseNodeId,
            type: "case",
            label: cid,
            sublabel: "Case ID",
            meta: { caseId: cid },
          });
          ensureEdge({
            id: `e:${caseNodeId}->${accId}`,
            source: caseNodeId,
            target: accId,
            label: "คดี",
            kind: "case_account",
          });
        }
      }
    }
  } else if (scope === "ips") {
    const filtered = sharedIps
      .filter((item) => {
        if (crossCaseOnly && item.case_count < 2) return false;
        if (q) {
          const hit =
            item.ip.toLowerCase().includes(q) ||
            item.isp_normalized.toLowerCase().includes(q) ||
            item.case_ids.some((c) => c.toLowerCase().includes(q)) ||
            item.accounts.some((a) => a.account_name.toLowerCase().includes(q)) ||
            item.known_entities.some(
              (ke) =>
                ke.display_name.toLowerCase().includes(q) ||
                ke.phones.some((p) => p.toLowerCase().includes(q))
            );
          if (!hit) return false;
        }
        return true;
      })
      .slice(0, limitClusters);

    for (const item of filtered) {
      const ipId = `ip:${item.ip}`;
      ensureNode({
        id: ipId,
        type: "ip",
        label: item.ip,
        sublabel: truncate(`${item.isp_normalized} (${item.total_events} IP)`, 28),
        meta: {
          ip: item.ip,
          isp: item.isp_normalized,
          eventCount: item.total_events,
          caseCount: item.case_count,
          accountCount: item.account_count,
          letterNumbers: item.letter_numbers,
        },
      });

      for (const acc of item.accounts.slice(0, 10)) {
        const accId = `acc:${acc.platform}:${acc.account_name}`;
        ensureNode({
          id: accId,
          type: "account",
          label: truncate(acc.account_name, 24),
          sublabel: acc.platform,
          meta: { platform: acc.platform, eventCount: acc.event_count },
        });
        ensureEdge({
          id: `e:${accId}->${ipId}`,
          source: accId,
          target: ipId,
          label: `${acc.event_count} IP`,
          weight: acc.event_count,
          kind: "account_ip",
        });

        const cIds = splitCases(acc.tpo_code || acc.inst_id).slice(0, 2);
        for (const cid of cIds) {
          const caseNodeId = `case:${cid}`;
          ensureNode({
            id: caseNodeId,
            type: "case",
            label: cid,
            sublabel: "Case ID",
            meta: { caseId: cid },
          });
          ensureEdge({
            id: `e:${caseNodeId}->${accId}`,
            source: caseNodeId,
            target: accId,
            label: "คดี",
            kind: "case_account",
          });
        }
      }

      addKnownEntities(ipId, item.known_entities);
    }
  } else {
    // ipv6
    const filtered = sharedSubnets
      .filter((item) => {
        if (crossCaseOnly && item.case_count < 2) return false;
        if (q) {
          const hit =
            item.subnet_prefix.toLowerCase().includes(q) ||
            item.isp_normalized.toLowerCase().includes(q) ||
            item.case_ids.some((c) => c.toLowerCase().includes(q)) ||
            item.accounts.some((a) => a.account_name.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .slice(0, limitClusters);

    for (const sub of filtered) {
      const subId = `sub:${sub.subnet_prefix}`;
      ensureNode({
        id: subId,
        type: "subnet",
        label: sub.subnet_prefix,
        sublabel: truncate(`${sub.isp_normalized} (${sub.distinct_ips_in_subnet} IP)`, 28),
        meta: {
          ip: sub.sample_ip,
          isp: sub.isp_normalized,
          eventCount: sub.total_events,
          caseCount: sub.case_count,
          accountCount: sub.account_count,
          letterNumbers: sub.letter_numbers,
        },
      });

      for (const acc of sub.accounts.slice(0, 10)) {
        const accId = `acc:${acc.platform}:${acc.account_name}`;
        ensureNode({
          id: accId,
          type: "account",
          label: truncate(acc.account_name, 24),
          sublabel: acc.platform,
          meta: { platform: acc.platform, eventCount: acc.event_count },
        });
        ensureEdge({
          id: `e:${accId}->${subId}`,
          source: accId,
          target: subId,
          label: `${acc.event_count} IP`,
          weight: acc.event_count,
          kind: "account_ip",
        });

        const cIds = splitCases(acc.tpo_code || acc.inst_id).slice(0, 2);
        for (const cid of cIds) {
          const caseNodeId = `case:${cid}`;
          ensureNode({
            id: caseNodeId,
            type: "case",
            label: cid,
            sublabel: "Case ID",
            meta: { caseId: cid },
          });
          ensureEdge({
            id: `e:${caseNodeId}->${accId}`,
            source: caseNodeId,
            target: accId,
            label: "คดี",
            kind: "case_account",
          });
        }
      }

      addKnownEntities(subId, sub.known_entities);
    }
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges: Array.from(edgeMap.values()),
  };
}

/**
 * Isolate connected component containing focusNodeId (like i2 "Select Connected").
 */
function isolateComponent(
  nodes: GraphNode[],
  edges: GraphEdge[],
  focusNodeId: string
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const adj = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, new Set());
    if (!adj.has(e.target)) adj.set(e.target, new Set());
    adj.get(e.source)!.add(e.target);
    adj.get(e.target)!.add(e.source);
  }
  const visited = new Set<string>();
  const queue = [focusNodeId];
  visited.add(focusNodeId);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const nb of adj.get(cur) || []) {
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }
  return {
    nodes: nodes.filter((n) => visited.has(n.id)),
    edges: edges.filter((e) => visited.has(e.source) && visited.has(e.target)),
  };
}

/**
 * Compute clean i2-style positions:
 * - "hierarchy": 5 structured left-to-right columns (Case -> Account -> IP/Subnet -> Entity -> Access IP)
 *   with barycenter ordering to minimize edge crossings.
 * - "force": Connected-component tiled force-directed layout so each gang/cluster forms a neat island.
 */
function computeLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  mode: ChartLayoutMode
): Record<string, { x: number; y: number }> {
  const pos: Record<string, { x: number; y: number }> = {};
  if (nodes.length === 0) return pos;

  if (mode === "hierarchy") {
    const colOrder: GraphNodeType[] = ["case", "account", "ip", "entity", "access_ip"];
    const getColIdx = (t: GraphNodeType) => (t === "subnet" ? 2 : colOrder.indexOf(t));

    // Group into active columns
    const rawCols: GraphNode[][] = [[], [], [], [], []];
    for (const n of nodes) {
      rawCols[getColIdx(n.type)].push(n);
    }

    // Build adjacency for barycenter crossing reduction
    const adj = new Map<string, string[]>();
    for (const e of edges) {
      if (!adj.has(e.source)) adj.set(e.source, []);
      if (!adj.has(e.target)) adj.set(e.target, []);
      adj.get(e.source)!.push(e.target);
      adj.get(e.target)!.push(e.source);
    }

    // Initial order: sort middle anchor column (IP/Entity) by degree desc
    for (const col of rawCols) {
      col.sort((a, b) => (adj.get(b.id)?.length || 0) - (adj.get(a.id)?.length || 0));
    }

    // 3 passes of barycenter ordering to untangle lines
    const orderIdx = new Map<string, number>();
    const refreshIdx = () => {
      rawCols.forEach((col) => col.forEach((n, i) => orderIdx.set(n.id, i)));
    };
    refreshIdx();

    for (let pass = 0; pass < 3; pass++) {
      for (let c = 1; c < rawCols.length; c++) {
        rawCols[c].sort((a, b) => {
          const avg = (id: string) => {
            const nbs = (adj.get(id) || []).filter((nb) => orderIdx.has(nb));
            if (!nbs.length) return 9999;
            return nbs.reduce((s, nb) => s + (orderIdx.get(nb) || 0), 0) / nbs.length;
          };
          return avg(a.id) - avg(b.id);
        });
        refreshIdx();
      }
      for (let c = rawCols.length - 2; c >= 0; c--) {
        rawCols[c].sort((a, b) => {
          const avg = (id: string) => {
            const nbs = (adj.get(id) || []).filter((nb) => orderIdx.has(nb));
            if (!nbs.length) return 9999;
            return nbs.reduce((s, nb) => s + (orderIdx.get(nb) || 0), 0) / nbs.length;
          };
          return avg(a.id) - avg(b.id);
        });
        refreshIdx();
      }
    }

    const activeCols = rawCols.filter((c) => c.length > 0);
    const colGapX = 290;
    const rowGapY = 92;
    const maxRows = Math.max(...activeCols.map((c) => c.length), 1);
    const totalH = maxRows * rowGapY;

    activeCols.forEach((col, cIdx) => {
      const colH = col.length * rowGapY;
      const startY = 80 + (totalH - colH) / 2;
      col.forEach((n, rIdx) => {
        pos[n.id] = {
          x: 150 + cIdx * colGapX,
          y: startY + rIdx * rowGapY,
        };
      });
    });

    return pos;
  }

  // --- Mode 2: Connected-component tiled Force-Directed layout ---
  const adj = new Map<string, Set<string>>();
  for (const n of nodes) adj.set(n.id, new Set());
  for (const e of edges) {
    adj.get(e.source)?.add(e.target);
    adj.get(e.target)?.add(e.source);
  }

  const visited = new Set<string>();
  const components: GraphNode[][] = [];
  for (const n of nodes) {
    if (visited.has(n.id)) continue;
    const comp: GraphNode[] = [];
    const q = [n];
    visited.add(n.id);
    while (q.length) {
      const cur = q.shift()!;
      comp.push(cur);
      for (const nbId of adj.get(cur.id) || []) {
        if (!visited.has(nbId)) {
          visited.add(nbId);
          const nbNode = nodes.find((x) => x.id === nbId);
          if (nbNode) q.push(nbNode);
        }
      }
    }
    components.push(comp);
  }

  // Sort largest clusters first
  components.sort((a, b) => b.length - a.length);

  // Tile components onto a clean 2D grid and run mini force simulation inside each cluster
  const colsPerRow = Math.max(1, Math.ceil(Math.sqrt(components.length)));
  let cursorX = 120;
  let cursorY = 120;
  let rowMaxH = 0;

  components.forEach((comp, idx) => {
    const compSet = new Set(comp.map((n) => n.id));
    const compEdges = edges.filter((e) => compSet.has(e.source) && compSet.has(e.target));
    const radius = Math.max(95, comp.length * 24);
    const localPos = new Map<string, { x: number; y: number; vx: number; vy: number }>();

    // Place highest-degree hub at center, rest on ring
    comp.sort((a, b) => (adj.get(b.id)?.size || 0) - (adj.get(a.id)?.size || 0));
    comp.forEach((n, i) => {
      if (i === 0 && comp.length > 2) {
        localPos.set(n.id, { x: 0, y: 0, vx: 0, vy: 0 });
      } else {
        const angle = (2 * Math.PI * i) / Math.max(1, comp.length - (comp.length > 2 ? 1 : 0));
        localPos.set(n.id, {
          x: Math.cos(angle) * radius,
          y: Math.sin(angle) * radius,
          vx: 0,
          vy: 0,
        });
      }
    });

    // 70 lightweight force iterations
    const kRepel = 26000;
    const kSpring = 0.045;
    const idealLen = 170;
    for (let iter = 0; iter < 70; iter++) {
      for (let i = 0; i < comp.length; i++) {
        const a = localPos.get(comp[i].id)!;
        for (let j = i + 1; j < comp.length; j++) {
          const b = localPos.get(comp[j].id)!;
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          const distSq = dx * dx + dy * dy + 1;
          const dist = Math.sqrt(distSq);
          const f = kRepel / distSq;
          dx = (dx / dist) * f;
          dy = (dy / dist) * f;
          a.vx += dx;
          a.vy += dy;
          b.vx -= dx;
          b.vy -= dy;
        }
      }
      for (const e of compEdges) {
        const a = localPos.get(e.source)!;
        const b = localPos.get(e.target)!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (dist - idealLen) * kSpring;
        const fx = (dx / dist) * f;
        const fy = (dy / dist) * f;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
      for (const p of localPos.values()) {
        // Gentle pull to origin
        p.vx -= p.x * 0.008;
        p.vy -= p.y * 0.008;
        p.vx *= 0.78;
        p.vy *= 0.78;
        p.x += Math.max(-30, Math.min(30, p.vx));
        p.y += Math.max(-30, Math.min(30, p.vy));
      }
    }

    // Compute bounding box of cluster
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of localPos.values()) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const w = Math.max(220, maxX - minX + 220);
    const h = Math.max(180, maxY - minY + 180);

    for (const [id, p] of localPos.entries()) {
      pos[id] = {
        x: cursorX + (p.x - minX) + 90,
        y: cursorY + (p.y - minY) + 70,
      };
    }

    rowMaxH = Math.max(rowMaxH, h);
    if ((idx + 1) % colsPerRow === 0) {
      cursorX = 120;
      cursorY += rowMaxH + 90;
      rowMaxH = 0;
    } else {
      cursorX += w + 90;
    }
  });

  return pos;
}

/**
 * Draw authentic i2-style icon glyph inside SVG node.
 */
function NodeGlyph({ type, color }: { type: GraphNodeType; color: string }) {
  switch (type) {
    case "entity":
      // Person silhouette
      return (
        <g stroke={color} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="0" cy="-5" r="4.5" />
          <path d="M-8 8 C-8 2, 8 2, 8 8" />
        </g>
      );
    case "case":
      // Case folder
      return (
        <g stroke={color} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-8 -6 L-2 -6 L0 -3 L8 -3 L8 7 L-8 7 Z" />
        </g>
      );
    case "account":
      // Social profile / page card
      return (
        <g stroke={color} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x="-8" y="-7" width="16" height="14" rx="2.5" />
          <line x1="-4" y1="-2" x2="4" y2="-2" />
          <line x1="-4" y1="2.5" x2="2" y2="2.5" />
        </g>
      );
    case "ip":
    case "subnet":
      // Network router / server
      return (
        <g stroke={color} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x="-8" y="-6" width="16" height="12" rx="2" />
          <circle cx="-4" cy="0" r="1.2" fill={color} />
          <line x1="0" y1="0" x2="5" y2="0" />
        </g>
      );
    case "access_ip":
      // 2nd-tier globe/link node
      return (
        <g stroke={color} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="0" cy="0" r="7.5" />
          <ellipse cx="0" cy="0" rx="3.5" ry="7.5" />
          <line x1="-7.5" y1="0" x2="7.5" y2="0" />
        </g>
      );
  }
}

export default function LinkChartCanvas({
  sharedIps,
  sharedSubnets,
  entities,
  search,
  crossCaseOnly,
  initialScope = "entities",
  initialFocusId = null,
  onOpenCaseDossier,
  onJumpToSearch,
}: Props) {
  const [scope, setScope] = useState<ChartScopeMode>(initialScope);
  const [layoutMode, setLayoutMode] = useState<ChartLayoutMode>("hierarchy");
  const [limitClusters, setLimitClusters] = useState<number>(15);
  const [lightTheme, setLightTheme] = useState<boolean>(false);
  const [showEdgeLabels, setShowEdgeLabels] = useState<boolean>(true);

  const [focusNodeId, setFocusNodeId] = useState<string | null>(initialFocusId);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialFocusId);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  // Sync external jump-to-chart focus
  useEffect(() => {
    if (initialScope) setScope(initialScope);
  }, [initialScope]);

  useEffect(() => {
    if (initialFocusId) {
      setFocusNodeId(initialFocusId);
      setSelectedNodeId(initialFocusId);
    }
  }, [initialFocusId]);

  // Build full graph for current scope
  const rawGraph = useMemo(
    () =>
      buildGraphData(
        scope,
        sharedIps,
        sharedSubnets,
        entities,
        limitClusters,
        crossCaseOnly,
        search
      ),
    [scope, sharedIps, sharedSubnets, entities, limitClusters, crossCaseOnly, search]
  );

  // Optionally isolate connected cluster around focusNodeId
  const graph = useMemo(() => {
    if (!focusNodeId) return rawGraph;
    if (!rawGraph.nodes.some((n) => n.id === focusNodeId)) return rawGraph;
    return isolateComponent(rawGraph.nodes, rawGraph.edges, focusNodeId);
  }, [rawGraph, focusNodeId]);

  // Compute positions & allow user drag overrides
  const basePositions = useMemo(
    () => computeLayout(graph.nodes, graph.edges, layoutMode),
    [graph.nodes, graph.edges, layoutMode]
  );
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({});

  useEffect(() => {
    setDragOverrides({});
  }, [scope, layoutMode, limitClusters, focusNodeId, crossCaseOnly, search]);

  const positionedNodes: PositionedNode[] = useMemo(
    () =>
      graph.nodes.map((n) => {
        const p = dragOverrides[n.id] || basePositions[n.id] || { x: 120, y: 120 };
        return { ...n, x: p.x, y: p.y };
      }),
    [graph.nodes, basePositions, dragOverrides]
  );

  const nodeById = useMemo(
    () => new Map(positionedNodes.map((n) => [n.id, n])),
    [positionedNodes]
  );

  // Viewport Pan & Zoom
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState<number>(0.9);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 20, y: 20 });
  const dragStateRef = useRef<
    | { mode: "none" }
    | { mode: "pan"; startX: number; startY: number; origPanX: number; origPanY: number }
    | { mode: "node"; nodeId: string; startX: number; startY: number; origX: number; origY: number }
  >({ mode: "none" });

  // Auto-fit viewport when graph changes
  const fitToScreen = () => {
    if (!positionedNodes.length || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const viewW = Math.max(400, rect.width);
    const viewH = Math.max(400, rect.height);
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const n of positionedNodes) {
      if (n.x - 100 < minX) minX = n.x - 100;
      if (n.x + 100 > maxX) maxX = n.x + 100;
      if (n.y - 45 < minY) minY = n.y - 45;
      if (n.y + 45 > maxY) maxY = n.y + 45;
    }
    const gw = Math.max(200, maxX - minX);
    const gh = Math.max(200, maxY - minY);
    const nextZoom = Math.max(0.25, Math.min(1.25, Math.min((viewW - 40) / gw, (viewH - 40) / gh)));
    setZoom(nextZoom);
    setPan({
      x: (viewW - gw * nextZoom) / 2 - minX * nextZoom,
      y: (viewH - gh * nextZoom) / 2 - minY * nextZoom,
    });
  };

  useEffect(() => {
    const t = setTimeout(fitToScreen, 40);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, layoutMode, limitClusters, focusNodeId, positionedNodes.length]);

  // Highlighted neighborhood (hover or select)
  const activeId = hoveredNodeId || selectedNodeId;
  const highlightedIds = useMemo(() => {
    if (!activeId) return null;
    const set = new Set<string>([activeId]);
    for (const e of graph.edges) {
      if (e.source === activeId) set.add(e.target);
      if (e.target === activeId) set.add(e.source);
    }
    return set;
  }, [activeId, graph.edges]);

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) || null : null;
  const selectedNeighbors = useMemo(() => {
    if (!selectedNodeId) return [];
    const list: Array<{ node: PositionedNode; relation: string }> = [];
    for (const e of graph.edges) {
      if (e.source === selectedNodeId) {
        const nb = nodeById.get(e.target);
        if (nb) list.push({ node: nb, relation: e.label || "เชื่อมโยง" });
      } else if (e.target === selectedNodeId) {
        const nb = nodeById.get(e.source);
        if (nb) list.push({ node: nb, relation: e.label || "เชื่อมโยง" });
      }
    }
    return list;
  }, [selectedNodeId, graph.edges, nodeById]);

  // Pointer handlers for Pan & Node Drag
  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest("[data-node-id]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: "pan",
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, node: PositionedNode) => {
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    setSelectedNodeId(node.id);
    dragStateRef.current = {
      mode: "node",
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.x,
      origY: node.y,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = dragStateRef.current;
    if (st.mode === "pan") {
      setPan({
        x: st.origPanX + (e.clientX - st.startX),
        y: st.origPanY + (e.clientY - st.startY),
      });
    } else if (st.mode === "node") {
      const dx = (e.clientX - st.startX) / zoom;
      const dy = (e.clientY - st.startY) / zoom;
      setDragOverrides((prev) => ({
        ...prev,
        [st.nodeId]: { x: st.origX + dx, y: st.origY + dy },
      }));
    }
  };

  const handleSvgPointerUp = () => {
    dragStateRef.current = { mode: "none" };
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.2, Math.min(2.5, z * factor)));
  };

  // Export SVG / PNG (2x high-resolution for Word/PowerPoint reports)
  const buildCleanExportSvg = (): { svgString: string; width: number; height: number } | null => {
    if (!positionedNodes.length) return null;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const n of positionedNodes) {
      if (n.x - 130 < minX) minX = n.x - 130;
      if (n.x + 130 > maxX) maxX = n.x + 130;
      if (n.y - 60 < minY) minY = n.y - 60;
      if (n.y + 60 > maxY) maxY = n.y + 60;
    }
    const pad = 40;
    const width = Math.max(900, Math.ceil(maxX - minX + pad * 2));
    const height = Math.max(560, Math.ceil(maxY - minY + pad * 2 + 54));
    const styles = lightTheme ? NODE_STYLE_LIGHT : NODE_STYLE_DARK;
    const bg = lightTheme ? "#ffffff" : "#05112b";
    const titleColor = lightTheme ? "#0f172a" : "#ffd000";
    const edgeColor = lightTheme ? "#64748b" : "#60a5fa";
    const edgeLabelBg = lightTheme ? "#f8fafc" : "#0a1d45";
    const edgeLabelText = lightTheme ? "#334155" : "#cbd5e1";

    const esc = (s: string) =>
      String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const ox = -minX + pad;
    const oy = -minY + pad + 44;

    const edgeSvg = graph.edges
      .map((e) => {
        const s = nodeById.get(e.source);
        const t = nodeById.get(e.target);
        if (!s || !t) return "";
        const x1 = s.x + ox;
        const y1 = s.y + oy;
        const x2 = t.x + ox;
        const y2 = t.y + oy;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const sw = e.weight && e.weight >= 10 ? 2.6 : 1.6;
        const lbl =
          showEdgeLabels && e.label
            ? `<rect x="${mx - 34}" y="${my - 9}" width="68" height="17" rx="4" fill="${edgeLabelBg}" stroke="${edgeColor}" stroke-opacity="0.35"/>` +
              `<text x="${mx}" y="${my + 3}" text-anchor="middle" font-size="9.5" font-family="sans-serif" fill="${edgeLabelText}">${esc(e.label)}</text>`
            : "";
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${edgeColor}" stroke-width="${sw}" stroke-opacity="0.7"/>${lbl}`;
      })
      .join("");

    const nodeSvg = positionedNodes
      .map((n) => {
        const st = styles[n.type];
        const x = n.x + ox;
        const y = n.y + oy;
        return (
          `<g transform="translate(${x},${y})">` +
          `<rect x="-94" y="-26" width="188" height="52" rx="10" fill="${st.fill}" stroke="${st.stroke}" stroke-width="2"/>` +
          `<text x="0" y="-4" text-anchor="middle" font-size="11.5" font-weight="700" font-family="sans-serif" fill="${st.text}">${esc(n.label)}</text>` +
          (n.sublabel
            ? `<text x="0" y="13" text-anchor="middle" font-size="9.5" font-family="sans-serif" fill="${st.sub}">${esc(n.sublabel)}</text>`
            : "") +
          `</g>`
        );
      })
      .join("");

    const scopeTitle =
      scope === "entities"
        ? "แผนผังความเชื่อมโยงตัวตนผู้จดทะเบียน ISP & Access IP ชั้นที่ 2"
        : scope === "ips"
        ? "แผนผังความเชื่อมโยง IP ไทยร่วมข้ามคดี"
        : "แผนผังความเชื่อมโยงเราเตอร์/ซิม IPv6 /64 ร่วม";

    const svgString =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      `<rect width="100%" height="100%" fill="${bg}"/>` +
      `<text x="24" y="30" font-size="16" font-weight="700" font-family="sans-serif" fill="${titleColor}">Link Analysis Chart (i2 Style) — ${esc(scopeTitle)}</text>` +
      `<text x="${width - 24}" y="30" text-anchor="end" font-size="11" font-family="sans-serif" fill="${edgeLabelText}">Nodes: ${positionedNodes.length} | Links: ${graph.edges.length} | ${new Date().toISOString().slice(0, 10)}</text>` +
      edgeSvg +
      nodeSvg +
      `</svg>`;

    return { svgString, width, height };
  };

  const handleExportSvg = () => {
    const built = buildCleanExportSvg();
    if (!built) return;
    const blob = new Blob([built.svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `i2_Link_Chart_${scope}_${new Date().toISOString().slice(0, 10)}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const built = buildCleanExportSvg();
    if (!built) return;
    const scale = 2;
    const img = new Image();
    const svgBlob = new Blob([built.svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(8192, built.width * scale);
      canvas.height = Math.min(8192, built.height * scale);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.scale(canvas.width / built.width, canvas.height / built.height);
        ctx.drawImage(img, 0, 0);
        const pngUrl = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = `i2_Link_Chart_${scope}_${new Date().toISOString().slice(0, 10)}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleExportAnx = () => {
    if (positionedNodes.length === 0) return;
    const scopeTitle =
      scope === "entities"
        ? "แผนผังความเชื่อมโยงตัวตนผู้จดทะเบียน ISP & Access IP ชั้นที่ 2"
        : scope === "ips"
        ? "แผนผังความเชื่อมโยง IP ไทยร่วมข้ามคดี"
        : "แผนผังความเชื่อมโยงเราเตอร์/ซิม IPv6 /64 ร่วม";
    downloadI2AnxFile({
      nodes: positionedNodes,
      edges: graph.edges,
      scope,
      scopeTitle,
      searchFilter: search.trim() || undefined,
    });
  };

  const styles = lightTheme ? NODE_STYLE_LIGHT : NODE_STYLE_DARK;

  return (
    <div className="space-y-3 text-xs">
      {/* i2 Link Chart Toolbar */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-blue-200 font-semibold">
              <span>ชุดข้อมูลบนชาร์ท:</span>
              <select
                value={scope}
                onChange={(e) => {
                  setFocusNodeId(null);
                  setSelectedNodeId(null);
                  setScope(e.target.value as ChartScopeMode);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#ffd000]/50 text-[#ffd000] font-bold"
              >
                <option value="entities">👤 เครือข่ายตัวตนผู้จดทะเบียน + Access IP ชั้น 2</option>
                <option value="ips">📶 เครือข่าย IP ไทยร่วมข้ามคดี</option>
                <option value="ipv6">📡 เครือข่ายเราเตอร์ IPv6 /64 ร่วม</option>
              </select>
            </label>

            <div className="inline-flex rounded-lg bg-[#05112b] border border-[#244894] p-0.5">
              <button
                type="button"
                onClick={() => setLayoutMode("hierarchy")}
                className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 transition ${
                  layoutMode === "hierarchy"
                    ? "bg-[#ffd000] text-[#05112b]"
                    : "text-blue-200 hover:bg-[#10285e]"
                }`}
                title="จัดเรียงเป็นคอลัมน์ซ้ายไปขวา (คดี → เพจ → IP → ผู้จดทะเบียน → Access IP) อ่านง่ายสำหรับรายงาน"
              >
                <GitBranch className="w-3.5 h-3.5" /> ผังลำดับชั้น
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("force")}
                className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 transition ${
                  layoutMode === "force"
                    ? "bg-[#ffd000] text-[#05112b]"
                    : "text-blue-200 hover:bg-[#10285e]"
                }`}
                title="จัดกลุ่มเป็นเกาะเครือข่ายแบบ i2 Analyst's Notebook"
              >
                <Network className="w-3.5 h-3.5" /> กลุ่มเครือข่าย (i2)
              </button>
            </div>

            <select
              value={limitClusters}
              onChange={(e) => setLimitClusters(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-blue-100 font-semibold"
              title="จำกัดจำนวนกลุ่มหลักเพื่อไม่ให้ชาร์ทแน่นเกินไป"
            >
              <option value={8}>แสดง Top 8 กลุ่ม</option>
              <option value={15}>แสดง Top 15 กลุ่ม</option>
              <option value={25}>แสดง Top 25 กลุ่ม</option>
              <option value={50}>แสดง Top 50 กลุ่ม</option>
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-blue-200 cursor-pointer">
              <input
                type="checkbox"
                checked={showEdgeLabels}
                onChange={(e) => setShowEdgeLabels(e.target.checked)}
                className="accent-[#ffd000]"
              />
              <span>ป้ายกำกับเส้น</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {focusNodeId && (
              <button
                type="button"
                onClick={() => setFocusNodeId(null)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> แสดงทุกกลุ่ม
              </button>
            )}
            <button
              type="button"
              onClick={() => setLightTheme((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#17367d] border border-[#274b9c] text-blue-100 font-semibold flex items-center gap-1"
              title="สลับพื้นหลังสีขาวสำหรับแคปลงรายงาน/PowerPoint"
            >
              {lightTheme ? <Moon className="w-3.5 h-3.5 text-[#ffd000]" /> : <Sun className="w-3.5 h-3.5 text-[#ffd000]" />}
              {lightTheme ? "โหมดมืด" : "โหมดรายงาน (ขาว)"}
            </button>
            <button
              type="button"
              onClick={handleExportAnx}
              disabled={positionedNodes.length === 0}
              className="px-2.5 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#ffe04d] disabled:opacity-40 text-[#05112b] font-bold flex items-center gap-1 shadow-sm"
              title="ส่งออกไฟล์ .anx สำหรับเปิดตรงใน IBM i2 Analyst's Notebook (ครบ Entity, Link, Attribute และ Card ตามข้อมูลที่กรอง)"
            >
              <Network className="w-3.5 h-3.5" /> ส่งออก .anx (i2)
            </button>
            <button
              type="button"
              onClick={handleExportPng}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1"
              title="บันทึกชาร์ทเป็นภาพ PNG ความละเอียดสูง 2x"
            >
              <Download className="w-3.5 h-3.5" /> PNG (HD)
            </button>
            <button
              type="button"
              onClick={handleExportSvg}
              className="px-2.5 py-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-sky-400/40 text-sky-200 font-bold flex items-center gap-1"
              title="บันทึกไฟล์เวกเตอร์ SVG"
            >
              SVG
            </button>
          </div>
        </div>

        {/* Legend Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1d3a78]/60 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            {(["case", "account", "ip", "subnet", "entity", "access_ip"] as GraphNodeType[]).map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5 text-blue-100">
                <span
                  className="w-3 h-3 rounded-sm border-2 inline-block"
                  style={{
                    backgroundColor: NODE_STYLE_DARK[t].fill,
                    borderColor: NODE_STYLE_DARK[t].stroke,
                  }}
                />
                <span>{NODE_STYLE_DARK[t].name}</span>
              </span>
            ))}
          </div>
          <div className="font-mono text-blue-300">
            โหนด: <strong className="text-white">{positionedNodes.length}</strong> · เส้นเชื่อมโยง:{" "}
            <strong className="text-[#ffd000]">{graph.edges.length}</strong> · ลากโหนดเพื่อจัดวางเองได้
          </div>
        </div>
      </div>

      {/* Main Canvas + Right Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-3">
        <div
          className={`${
            selectedNode ? "xl:col-span-3" : "xl:col-span-4"
          } relative rounded-xl border border-[#1d3a78] overflow-hidden select-none`}
          style={{
            height: "660px",
            backgroundColor: lightTheme ? "#f8fafc" : "#040d21",
          }}
        >
          {/* Floating Zoom Controls */}
          <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-lg bg-[#0a1d45]/95 border border-[#244894] p-1 shadow-lg">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, z * 1.2))}
              className="p-1.5 rounded hover:bg-[#163475] text-blue-100"
              title="ซูมเข้า"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <span className="px-1.5 font-mono text-[11px] text-[#ffd000] min-w-[44px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.2, z / 1.2))}
              className="p-1.5 rounded hover:bg-[#163475] text-blue-100"
              title="ซูมออก"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={fitToScreen}
              className="p-1.5 rounded hover:bg-[#163475] text-blue-100"
              title="จัดพอดีหน้าจอ"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>

          {positionedNodes.length === 0 ? (
            <div className="w-full h-full flex items-center justify-center text-sm text-blue-300">
              ไม่พบข้อมูลความเชื่อมโยงตามเงื่อนไขที่เลือก
            </div>
          ) : (
            <svg
              ref={svgRef}
              className="w-full h-full cursor-grab active:cursor-grabbing"
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onWheel={handleWheel}
            >
              <defs>
                {/* Subtle tactical grid background */}
                <pattern
                  id="i2-grid"
                  width="36"
                  height="36"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 36 0 L 0 0 0 36"
                    fill="none"
                    stroke={lightTheme ? "#e2e8f0" : "#0e224d"}
                    strokeWidth="1"
                  />
                </pattern>
                <marker
                  id="i2-arrow"
                  viewBox="0 0 10 10"
                  refX="22"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill={lightTheme ? "#64748b" : "#60a5fa"} />
                </marker>
              </defs>

              <rect width="100%" height="100%" fill="url(#i2-grid)" />

              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* Edges */}
                {graph.edges.map((e) => {
                  const s = nodeById.get(e.source);
                  const t = nodeById.get(e.target);
                  if (!s || !t) return null;
                  const isHighlighted =
                    !highlightedIds || (highlightedIds.has(e.source) && highlightedIds.has(e.target));
                  const strokeColor =
                    e.kind === "entity_access"
                      ? lightTheme
                        ? "#7c3aed"
                        : "#a78bfa"
                      : e.kind === "ip_entity"
                      ? lightTheme
                        ? "#059669"
                        : "#34d399"
                      : e.kind === "case_account"
                      ? lightTheme
                        ? "#e11d48"
                        : "#fb7185"
                      : lightTheme
                      ? "#0284c7"
                      : "#38bdf8";

                  const mx = (s.x + t.x) / 2;
                  const my = (s.y + t.y) / 2;
                  const sw = e.weight && e.weight >= 10 ? 2.8 : 1.7;

                  return (
                    <g key={e.id} opacity={isHighlighted ? 0.92 : 0.14}>
                      <line
                        x1={s.x}
                        y1={s.y}
                        x2={t.x}
                        y2={t.y}
                        stroke={strokeColor}
                        strokeWidth={sw}
                        strokeDasharray={e.kind === "entity_access" ? "5 3" : undefined}
                      />
                      {showEdgeLabels && e.label && (
                        <g transform={`translate(${mx}, ${my})`}>
                          <rect
                            x="-34"
                            y="-9"
                            width="68"
                            height="17"
                            rx="4"
                            fill={lightTheme ? "#ffffff" : "#071638"}
                            stroke={strokeColor}
                            strokeWidth="0.8"
                            strokeOpacity="0.6"
                          />
                          <text
                            x="0"
                            y="3"
                            textAnchor="middle"
                            fontSize="9"
                            fill={lightTheme ? "#1e293b" : "#e2e8f0"}
                            className="pointer-events-none"
                          >
                            {e.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Nodes */}
                {positionedNodes.map((n) => {
                  const st = styles[n.type];
                  const isSelected = selectedNodeId === n.id;
                  const isDimmed = highlightedIds && !highlightedIds.has(n.id);

                  return (
                    <g
                      key={n.id}
                      data-node-id={n.id}
                      transform={`translate(${n.x}, ${n.y})`}
                      opacity={isDimmed ? 0.18 : 1}
                      className="cursor-pointer"
                      onPointerDown={(e) => handleNodePointerDown(e, n)}
                      onMouseEnter={() => setHoveredNodeId(n.id)}
                      onMouseLeave={() => setHoveredNodeId(null)}
                      onDoubleClick={() => {
                        if (n.type === "case" && n.meta.caseId && onOpenCaseDossier) {
                          onOpenCaseDossier(n.meta.caseId);
                        } else {
                          setFocusNodeId((prev) => (prev === n.id ? null : n.id));
                        }
                      }}
                    >
                      {/* Selection glow */}
                      {isSelected && (
                        <rect
                          x="-102"
                          y="-32"
                          width="204"
                          height="64"
                          rx="13"
                          fill="none"
                          stroke="#ffd000"
                          strokeWidth="3"
                          strokeDasharray="6 3"
                        />
                      )}

                      {/* Card Body */}
                      <rect
                        x="-96"
                        y="-27"
                        width="192"
                        height="54"
                        rx="10"
                        fill={st.fill}
                        stroke={st.stroke}
                        strokeWidth={isSelected ? 2.6 : 1.8}
                      />

                      {/* Left Icon Badge */}
                      <circle
                        cx="-74"
                        cy="0"
                        r="14"
                        fill={lightTheme ? "#ffffff" : "#05112b"}
                        stroke={st.stroke}
                        strokeWidth="1.5"
                      />
                      <g transform="translate(-74, 0)">
                        <NodeGlyph type={n.type} color={st.stroke} />
                      </g>

                      {/* Primary + Secondary Labels */}
                      <text
                        x="-52"
                        y="-4"
                        fontSize="11"
                        fontWeight="700"
                        fill={st.text}
                        className="pointer-events-none"
                      >
                        {truncate(n.label, 21)}
                      </text>
                      {n.sublabel && (
                        <text
                          x="-52"
                          y="12"
                          fontSize="9.2"
                          fill={st.sub}
                          className="pointer-events-none"
                        >
                          {truncate(n.sublabel, 25)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
        </div>

        {/* Right-hand i2 Inspector Panel */}
        {selectedNode && (
          <div className="xl:col-span-1 rounded-xl bg-[#0a1d45] border border-[#ffd000]/50 p-3.5 flex flex-col gap-3 max-h-[660px] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-[#1d3a78]">
              <div className="min-w-0">
                <span
                  className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold mb-1"
                  style={{
                    backgroundColor: NODE_STYLE_DARK[selectedNode.type].fill,
                    color: NODE_STYLE_DARK[selectedNode.type].text,
                    border: `1px solid ${NODE_STYLE_DARK[selectedNode.type].stroke}`,
                  }}
                >
                  {NODE_STYLE_DARK[selectedNode.type].badge}
                </span>
                <div className="text-sm font-extrabold text-white break-words">
                  {selectedNode.label}
                </div>
                {selectedNode.sublabel && (
                  <div className="text-[11px] font-mono text-blue-300 mt-0.5 break-words">
                    {selectedNode.sublabel}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="p-1 rounded hover:bg-[#163475] text-blue-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Metadata */}
            <div className="space-y-1.5 text-[11px] text-blue-100">
              {selectedNode.meta.userIds && selectedNode.meta.userIds.length > 0 && (
                <div className="font-mono text-emerald-300">
                  เลขบัตร / User ID: {selectedNode.meta.userIds.join(" , ")}
                </div>
              )}
              {selectedNode.meta.phones && selectedNode.meta.phones.length > 0 && (
                <div className="flex items-center gap-1.5 font-mono font-bold text-[#ffd000]">
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>{selectedNode.meta.phones.join(" , ")}</span>
                </div>
              )}
              {selectedNode.meta.addresses && selectedNode.meta.addresses.length > 0 && (
                <div className="flex items-start gap-1.5 text-slate-200">
                  <MapPin className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                  <span>{selectedNode.meta.addresses.join(" | ")}</span>
                </div>
              )}
              {selectedNode.meta.isp && (
                <div>
                  <span className="text-blue-300">ผู้ให้บริการ: </span>
                  <strong className="text-white">{selectedNode.meta.isp}</strong>
                </div>
              )}
              {selectedNode.meta.country && (
                <div>
                  <span className="text-blue-300">ประเทศ: </span>
                  <strong className="text-white">{selectedNode.meta.country}</strong>
                </div>
              )}
              {selectedNode.meta.datetimes && selectedNode.meta.datetimes.length > 0 && (
                <div className="font-mono text-sky-200">
                  <span className="text-blue-300 font-sans">วันเวลาที่ใช้งานไอพี: </span>
                  {selectedNode.meta.datetimes.join(" , ")}
                </div>
              )}
              {selectedNode.meta.letterNumbers && selectedNode.meta.letterNumbers.length > 0 && (
                <div className="font-mono text-sky-300">
                  เลขหมายเรียก: {selectedNode.meta.letterNumbers.join(" , ")}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setFocusNodeId((prev) => (prev === selectedNode.id ? null : selectedNode.id))
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#ffd000]/40 text-[#ffd000] font-bold flex items-center gap-1"
              >
                <Focus className="w-3.5 h-3.5" />
                {focusNodeId === selectedNode.id ? "แสดงทุกกลุ่ม" : "โฟกัสเฉพาะเครือข่ายนี้"}
              </button>

              {selectedNode.type === "case" && selectedNode.meta.caseId && onOpenCaseDossier && (
                <button
                  type="button"
                  onClick={() => onOpenCaseDossier(selectedNode.meta.caseId!)}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1"
                >
                  <FolderKanban className="w-3.5 h-3.5" /> เปิดแฟ้มสรุปคดี
                </button>
              )}

              {(selectedNode.type === "ip" ||
                selectedNode.type === "access_ip" ||
                selectedNode.type === "account") &&
                onJumpToSearch && (
                  <button
                    type="button"
                    onClick={() => onJumpToSearch(selectedNode.meta.ip || selectedNode.label)}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-bold flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> ดูในแดชบอร์ด
                  </button>
                )}
            </div>

            {/* Connected Nodes List */}
            <div className="pt-2 border-t border-[#1d3a78] space-y-1.5">
              <div className="font-bold text-blue-200">
                เชื่อมโยงโดยตรง ({selectedNeighbors.length} โหนด)
              </div>
              <div className="space-y-1">
                {selectedNeighbors.map(({ node, relation }, idx) => (
                  <button
                    key={`${node.id}-${idx}`}
                    type="button"
                    onClick={() => setSelectedNodeId(node.id)}
                    className="w-full text-left rounded-lg bg-[#05112b] hover:bg-[#10285e] border border-[#1d3a78] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{node.label}</div>
                      {node.sublabel && (
                        <div className="text-[10px] text-blue-300 truncate">{node.sublabel}</div>
                      )}
                    </div>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#133273] text-[#ffd000] shrink-0">
                      {relation}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
