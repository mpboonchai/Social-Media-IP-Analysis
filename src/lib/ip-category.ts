export type IpCategoryCode =
  | "MOBILE_TH"
  | "HOME_TH"
  | "IDC_CLOUD_VPN"
  | "FOREIGN_ISP"
  | "UNKNOWN";

export type IpCategoryFilterValue = "" | "THAI_SUBSCRIBER" | IpCategoryCode;

export interface IpCategoryMeta {
  code: IpCategoryCode;
  shortLabel: string;
  exportLabel: string;
  tooltip: string;
  badgeCls: string;
}

export const IP_CATEGORY_META: Record<IpCategoryCode, IpCategoryMeta> = {
  MOBILE_TH: {
    code: "MOBILE_TH",
    shortLabel: "📱 มือถือไทย",
    exportLabel: "มือถือไทย (Mobile)",
    tooltip:
      "เครือข่ายมือถือไทย (AIS / TRUE / DTAC / NT) — ขอข้อมูลผู้จดทะเบียนซิมได้ (TRUE/DTAC ควรรีบขอภายใน 20 วัน, AIS/NT ภายใน 90 วัน)",
    badgeCls: "bg-sky-950/90 text-sky-200 border border-sky-400/50",
  },
  HOME_TH: {
    code: "HOME_TH",
    shortLabel: "🏠 เน็ตบ้าน/องค์กรไทย",
    exportLabel: "เน็ตบ้าน/องค์กรไทย (Home/Broadband)",
    tooltip:
      "อินเทอร์เน็ตบ้าน / ไฟเบอร์ / องค์กรไทย (AIS Fibre / TrueNet / 3BB / NT) — ระบุชื่อผู้จดทะเบียนและที่อยู่ติดตั้งได้แม่นยำสูง (เก็บ Log 90 วัน)",
    badgeCls: "bg-emerald-950/90 text-emerald-200 border border-emerald-400/50",
  },
  IDC_CLOUD_VPN: {
    code: "IDC_CLOUD_VPN",
    shortLabel: "☁️ IDC / Cloud / VPN",
    exportLabel: "IDC / Cloud / VPN",
    tooltip:
      "เซิร์ฟเวอร์ IDC / Cloud / VPS / VPN / Proxy — ควรออกหมายขอ Log จราจร 90 วัน (ข้อ 3) เพื่อหา Access IP จริงของผู้ใช้งานชั้นที่ 2",
    badgeCls: "bg-violet-950/90 text-violet-200 border border-violet-400/50",
  },
  FOREIGN_ISP: {
    code: "FOREIGN_ISP",
    shortLabel: "🌐 เน็ตต่างประเทศ",
    exportLabel: "เน็ต/มือถือต่างประเทศ (Foreign ISP)",
    tooltip:
      "เครือข่ายมือถือ/อินเทอร์เน็ตต่างประเทศ (เช่น แนวชายแดนเมียนมา กัมพูชา ลาว หรือผู้ให้บริการต่างประเทศ)",
    badgeCls: "bg-amber-950/90 text-amber-200 border border-amber-400/50",
  },
  UNKNOWN: {
    code: "UNKNOWN",
    shortLabel: "—",
    exportLabel: "ไม่ระบุ",
    tooltip: "ไม่มีข้อมูล IP หรือยังไม่ทราบเครือข่าย RDAP",
    badgeCls: "bg-slate-800/80 text-slate-300 border border-slate-600/50",
  },
};

/**
 * High-precision classifier mapping RDAP (country, network_name, owner_name, ip_type)
 * into actionable cybercrime investigation IP categories.
 */
export function classifyIpNetworkCategory(
  countryRaw?: string | null,
  netRaw?: string | null,
  ownRaw?: string | null,
  ipTypeRaw?: string | null
): IpCategoryCode {
  const country = String(countryRaw || "").trim();
  const net = String(netRaw || "").trim();
  const own = String(ownRaw || "").trim();
  const ipType = String(ipTypeRaw || "").trim().toLowerCase();
  const combined = `${net} ${own}`.toLowerCase();

  if (!net && !own && !country) return "UNKNOWN";

  // 1. Explicit IDC / Cloud / VPS / Hosting / VPN / Proxy / IP Lease Brokers (Thai & Global)
  const isCloudVpn =
    ipType === "vpn" ||
    ipType === "proxy" ||
    ipType === "cloud" ||
    ipType === "data center" ||
    /cloudflare|zenlayer|zen-sg|zl-lax|zenla-|readyidc|readyi-|siamdataidc|cat-idc|idc-csloxinfo|\bidc\b|bangmod|public-th|cloud\s*hosting|nipa|proen|\binet\b|internet\s+thailand|metrabyte|ruk-com|ap-network|tan\s*spirit|san-idc|server\s*&\s*networking|vp-infotech|vp\s+infotech|vicl-th|visperhost|netutils-mnt|internet\s+utilities|prefixbroker|equidity|cloud\s+innovation|diamond\s+ip|esker\s+broadband|nexphase|julongyun|gary\s+thorpe|gt739-ap|thaieasyvps|packethub|optimatech|expansi|logicweb|zcom|gmo\s+internet|cdnetworks|quantil|cyberzonehub|data\s*cent(er|re)|min-proxy|\bproxy\b|tarken|fra\s+nog|coretelnet|private\s+customer|amazon|\baws\b|google|microsoft|azure|digitalocean|linode|akamai|ovh|hetzner|vultr|contabo|choopa|m247|datacamp|cdn77|datapacket|leaseweb|alibaba|aliyun|tencent|aceville|oracle|fastly|\bgtt\b|megapath|cogent|hurricane|starlink|spacenet|mullvad|nordvpn|protonvpn|expressvpn|surfshark|cyberghost|private\s+internet\s+access|vpsquan|\bvps\b|hosting|colocation/.test(
      combined
    );

  if (isCloudVpn) return "IDC_CLOUD_VPN";

  const isThai = country.toLowerCase() === "thailand" || /-th\b/i.test(net);

  if (isThai) {
    // 2. Thai Home Broadband / Fiber / Corporate Leased Line (strictly check AIS Fibre & TrueNet BEFORE AIS/True Mobile)
    if (
      /ais[\s_-]*fibre|aisfibre|ais[\s_-]*corporate|\bsbn\b|trueinternet|truenet|truebb|true_bb|true-consumer|truewifi|true-corporate|true\s+internet|shasta-adslfix|triple\s*t|\b3bb\b|tttbb|totnet|tot-net|tot-as|tot-ap|tot\s+public|cat-bb|cat\s+broadband|nt1-bb|cat-isp-net|cat-east|cat-south|ntpcl|csloxinfo|cs\s*loxinfo|\buih\b|united\s+information\s+highway|symphony|jastel|moe-th|uninet|de-th-corp|de-corp/.test(
        combined
      ) &&
      !/ais[\s_-]*mobile|tot[\s_-]*mobile|cat-my/i.test(combined)
    ) {
      return "HOME_TH";
    }

    // 3. Thai Mobile Operators (AIS Mobile/AWN, TrueMove H, DTAC Mobile, My by NT / TOT Mobile)
    if (
      /awn[\s_-]*co|ais[\s_-]*mobile|advanced\s+wireless|advanced\s+info|truemove|true\s*move|realmove|dtac|trinet|tot[\s_-]*mobile|cat-my|\bmy\s+by\s+nt\b/.test(
        combined
      )
    ) {
      return "MOBILE_TH";
    }

    // Remaining Thailand networks (universities, government agencies, regional broadband)
    return "HOME_TH";
  }

  // 4. Non-Thai ISP (border/foreign mobile & broadband telecoms)
  return "FOREIGN_ISP";
}

export function resolveIpCategoryMeta(opts: {
  network_category?: string | null;
  no_ip_data?: number | boolean | null;
  country?: string | null;
  network?: string | null;
  owner?: string | null;
  ip_type?: string | null;
}): IpCategoryMeta {
  if (Number(opts.no_ip_data)) return IP_CATEGORY_META.UNKNOWN;
  if (/ais[\s_-]*mobile/i.test(String(opts.network || ""))) {
    return IP_CATEGORY_META.MOBILE_TH;
  }
  const raw = String(opts.network_category || "").trim().toUpperCase() as IpCategoryCode;
  if (raw && raw in IP_CATEGORY_META) {
    return IP_CATEGORY_META[raw];
  }
  const computed = classifyIpNetworkCategory(opts.country, opts.network, opts.owner, opts.ip_type);
  return IP_CATEGORY_META[computed];
}
