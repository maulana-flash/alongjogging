import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Map, { Layer, Marker, NavigationControl, Source } from "react-map-gl/maplibre";
import { setWorkerUrl } from "maplibre-gl";
import mapLibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { LngLatBounds } from "maplibre-gl";
import { QRCodeSVG } from "qrcode.react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, BadgeCheck, Bell, Bike, Bookmark, CalendarDays,
  Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock3, Compass, Crown,
  Copy, Crosshair, Dumbbell, Footprints, Heart, ImagePlus, Landmark, Layers3, LogOut, MapPin, Menu, Navigation,
  Plus, Printer, QrCode, ReceiptText, RefreshCw, Route, Search, Settings2, ShieldCheck, Sparkles, Star, Store, TicketCheck, Timer,
  TrendingUp, Trophy, Users, Wallet, X, Zap,
} from "lucide-react";
import {
  CartesianGrid as Grid, Line, LineChart, ResponsiveContainer as ChartWrap, Tooltip as ChartTooltip,
  XAxis as ChartXAxis, YAxis as ChartYAxis,
} from "recharts";

const API = "/api";
const QR_BASE_URL_STORAGE_KEY = "alongjogging-qr-base-url";
setWorkerUrl(mapLibreWorkerUrl);
const standardStyle = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const threeDStyle = "https://tiles.openfreemap.org/styles/liberty";
const satelliteStyle = {
  version: 8,
  sources: {
    imagery: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      attribution: "Tiles © Esri",
    },
  },
  layers: [{ id: "imagery", type: "raster", source: "imagery" }],
};

async function request(path, options = {}, token) {
  const headers = { ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Permintaan tidak berhasil.");
  return data;
}

function currency(amount) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(amount || 0));
}

function bookingStatusLabel(status) {
  return {
    booked: "Menunggu penitipan",
    checked_in: "Sedang Dititipkan",
    completed: "Sudah Diambil",
    cancelled: "Dibatalkan",
    expired: "Kedaluwarsa",
  }[status] || status;
}

function getQrBaseUrl() {
  const saved = localStorage.getItem(QR_BASE_URL_STORAGE_KEY);
  try {
    return new URL(saved || window.location.origin, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
}

function bookingVerificationUrl(code, action = "deposit", bookingCode = "") {
  const url = new URL("/verifikasi-pos", getQrBaseUrl());
  url.searchParams.set("code", String(code));
  url.searchParams.set("action", action);
  if (bookingCode) url.searchParams.set("booking", String(bookingCode));
  return url.toString();
}

function parseVerificationInput(value) {
  const entered = String(value || "").trim();
  if (!/^https?:\/\//i.test(entered)) return { code: entered, bookingCode: "", action: "" };
  try {
    const url = new URL(entered);
    return {
      code: url.searchParams.get("code")?.trim() || entered,
      bookingCode: url.searchParams.get("booking")?.trim() || "",
      action: url.searchParams.get("action")?.trim() || "",
    };
  } catch {
    return { code: entered, bookingCode: "", action: "" };
  }
}

const VIP_FREE_STORAGE_QUOTA = 6;
const STORAGE_NORMAL_RATE = 3000;
const STORAGE_MEMBER_RATE = 2000;

function posCategoryLabel(itemType) {
  if (itemType === "storage" || itemType === "equipment") return "Penitipan / Peminjaman";
  if (itemType === "beverage_snack") return "Minuman & camilan";
  return itemType || "Layanan pos";
}

const facilityCategoryOptions = [
  ["alongpoint", "Pos AlongPoint"],
  ["mushola", "Mushola"],
  ["toilet", "WC / Toilet"],
  ["parkir", "Parkir"],
  ["gazebo", "Gazebo"],
  ["fasilitas_umum", "Fasilitas umum lainnya"],
];
const alongPointCategories = new Set(["alongpoint", "pos_alongpoint", "pos_along_point", "posalongpoint", "along_point", "pos", "layanan_pos", "pos_penitipan", "pos_peminjaman"]);

function normalizedFacilityCategory(category) {
  return String(category || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function isAlongPoint(facilityOrCategory) {
  const category = typeof facilityOrCategory === "string" ? facilityOrCategory : facilityOrCategory?.category;
  return alongPointCategories.has(normalizedFacilityCategory(category));
}

function facilityCategoryLabel(category) {
  if (isAlongPoint(category)) return "Pos AlongPoint";
  const normalized = normalizedFacilityCategory(category);
  return facilityCategoryOptions.find(([value]) => value === normalized)?.[1] || category || "Fasilitas umum";
}

function facilityCategoryFormValue(category) {
  const normalized = normalizedFacilityCategory(category);
  if (isAlongPoint(category)) return "alongpoint";
  return facilityCategoryOptions.some(([value]) => value === normalized) ? normalized : category || "fasilitas_umum";
}

function pointDistanceAndDirection(origin, destination) {
  if (!Array.isArray(origin) || !Array.isArray(destination)) return null;
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const [longitude1, latitude1] = origin.map(Number);
  const [longitude2, latitude2] = destination.map(Number);
  if (![longitude1, latitude1, longitude2, latitude2].every(Number.isFinite)) return null;
  const latitudeDelta = toRadians(latitude2 - latitude1);
  const longitudeDelta = toRadians(longitude2 - longitude1);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(toRadians(latitude1)) * Math.cos(toRadians(latitude2)) * Math.sin(longitudeDelta / 2) ** 2;
  const distanceMeters = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const y = Math.sin(longitudeDelta) * Math.cos(toRadians(latitude2));
  const x = Math.cos(toRadians(latitude1)) * Math.sin(toRadians(latitude2))
    - Math.sin(toRadians(latitude1)) * Math.cos(toRadians(latitude2)) * Math.cos(longitudeDelta);
  const bearing = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  const directions = ["Utara", "Timur Laut", "Timur", "Tenggara", "Selatan", "Barat Daya", "Barat", "Barat Laut"];
  return { distanceMeters: Math.round(distanceMeters), direction: directions[Math.round(bearing / 45) % directions.length] };
}

function distanceOf(route) {
  const line = route?.route_path?.coordinates || [];
  let meters = 0;
  for (let index = 1; index < line.length; index += 1) {
    const [lon1, lat1] = line[index - 1];
    const [lon2, lat2] = line[index];
    const radians = (value) => value * Math.PI / 180;
    const a = Math.sin(radians(lat2 - lat1) / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lon2 - lon1) / 2) ** 2;
    meters += 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  return meters / 1000;
}

function routePositionAt(line, progress) {
  if (!line.length) return { coordinate: null, coordinates: [] };
  if (line.length === 1) return { coordinate: line[0], coordinates: [line[0]] };
  const segmentLengths = line.slice(1).map((point, index) => {
    const [lon1, lat1] = line[index];
    const [lon2, lat2] = point;
    const radians = (value) => value * Math.PI / 180;
    const a = Math.sin(radians(lat2 - lat1) / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lon2 - lon1) / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  });
  const total = segmentLengths.reduce((sum, length) => sum + length, 0);
  let remaining = total * Math.max(0, Math.min(1, progress));
  for (let index = 0; index < segmentLengths.length; index += 1) {
    const length = segmentLengths[index];
    if (remaining <= length || index === segmentLengths.length - 1) {
      const ratio = length ? Math.min(1, remaining / length) : 0;
      const start = line[index];
      const end = line[index + 1];
      const coordinate = [start[0] + (end[0] - start[0]) * ratio, start[1] + (end[1] - start[1]) * ratio];
      return { coordinate, coordinates: [...line.slice(0, index + 1), coordinate] };
    }
    remaining -= length;
  }
  return { coordinate: line[line.length - 1], coordinates: line };
}

function closePolygonRing(coordinates) {
  if (coordinates.length < 3) return coordinates;
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  return first[0] === last[0] && first[1] === last[1] ? coordinates : [...coordinates, first];
}

function openPolygonRing(value) {
  const rings = value?.type === "Polygon" ? value.coordinates : value;
  const ring = Array.isArray(rings?.[0]?.[0]) ? rings[0] : [];
  if (ring.length > 1) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) return ring.slice(0, -1);
  }
  return ring;
}

function initials(name = "Pelari") {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function Avatar({ name, photoUrl, small = false }) {
  return <div className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-[#dce9d9] font-bold text-[#3d684a] ${small ? "h-9 w-9 text-xs" : "h-11 w-11 text-sm"}`}>{photoUrl ? <img src={photoUrl} alt={`Foto profil ${name}`} className="h-full w-full object-cover" /> : initials(name)}</div>;
}

function Badge({ children, tone = "green" }) {
  const styles = {
    green: "bg-[#eaf4e8] text-[#377047]",
    gold: "bg-[#fff4d8] text-[#a46b05]",
    gray: "bg-[#f0f2ed] text-[#747d75]",
    coral: "bg-[#fff0e9] text-[#bc6948]",
    dark: "bg-[#24392b] text-white",
  };
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${styles[tone]}`}>{children}</span>;
}

function Button({ children, onClick, variant = "primary", className = "", type = "button", disabled = false }) {
  const variants = {
    primary: "bg-[#326b45] text-white hover:bg-[#285c39] shadow-[0_8px_18px_#326b4520]",
    secondary: "border border-[#dfe5dc] bg-white text-[#435548] hover:bg-[#f8faf6]",
    soft: "bg-[#eaf3e8] text-[#326b45] hover:bg-[#dfeedd]",
    plain: "text-[#657469] hover:bg-[#f0f3ed]",
    danger: "bg-[#fff0ed] text-[#bd5546] hover:bg-[#ffe3dd]",
  };
  return <button disabled={disabled} type={type} onClick={onClick} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}>{children}</button>;
}

function Panel({ children, className = "" }) {
  return <section className={`box-border min-w-0 max-w-full rounded-[22px] border border-[#e9ede6] bg-white p-5 shadow-[0_4px_18px_#253a2b06] md:p-6 ${className}`}>{children}</section>;
}

function AdvertisementMedia({ ad, className = "", controls = false, autoPlay = false }) {
  if (!ad?.image_url) return <div className={`grid place-items-center bg-[#e8f0e5] text-[#6c8c68] ${className}`}><Sparkles size={28} /></div>;
  if (ad.media_type === "video") {
    return <video src={ad.image_url} controls={controls} autoPlay={autoPlay} muted={autoPlay} loop={autoPlay} playsInline preload="metadata" className={`bg-[#1d2b21] ${className}`} />;
  }
  return <img src={ad.image_url} alt={ad.ad_title || "Iklan"} loading="lazy" className={`bg-[#f3f5f1] object-cover ${className}`} />;
}

function Field({ label, className = "", inputRef, ...props }) {
  return <label className={`block ${className}`}><span className="mb-1.5 block text-xs font-bold text-[#526157]">{label}</span><input ref={inputRef} {...props} className={`w-full rounded-xl border border-[#e2e8df] bg-white px-3.5 py-3 text-sm text-[#27382c] outline-none transition placeholder:text-[#a4aca5] focus:border-[#70a47a] focus:ring-4 focus:ring-[#70a47a17] ${props.className || ""}`} /></label>;
}

function Login({ onLogin, busy, error, clearError }) {
  const [portal, setPortal] = useState("user");
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const submit = (event) => {
    event.preventDefault();
    onLogin({ portal, registering, fullName: name, email, password });
  };
  const setTab = (next) => {
    setPortal(next);
    setRegistering(false);
    clearError();
  };
  return (
    <main className="min-h-screen bg-[#f7f8f4]">
      <header className="mx-auto flex max-w-[1440px] items-center justify-between px-5 py-6 md:px-12">
        <Brand />
        <div className="flex items-center gap-2"><button type="button" onClick={() => window.location.reload()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#e7ebe5] bg-white px-3 text-xs font-bold text-[#728074] shadow-sm hover:text-[#4c7851]"><RefreshCw size={14} />Refresh</button><div className="hidden items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#6b786d] shadow-sm sm:flex"><MapPin size={14} className="text-[#4d8759]" /> Sungailiat, Bangka</div></div>
      </header>
      <div className="mx-auto grid max-w-[1440px] items-center gap-12 px-5 pb-12 pt-5 md:grid-cols-[1.05fr_.95fr] md:px-12 md:pb-20 md:pt-10">
        <div className="max-w-[620px]">
          <Badge><Sparkles size={12} /> GERAK LEBIH JAUH, BARENG-BARENG</Badge>
          <h1 className="font-display mt-6 text-[clamp(2.6rem,6vw,5.25rem)] font-extrabold leading-[1.04] tracking-[-.055em] text-[#21372a]">Setiap langkah<br />punya <span className="text-[#57865a]">ceritanya.</span></h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-[#738076]">Temukan rute favorit, rayakan progres lari, dan kenali tempat terbaik untuk bergerak di Sungailiat.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {[["01", "Pilih rute lokal"], ["02", "Catat langkahmu"], ["03", "Berbagi cerita"]].map(([number, text]) => <div key={number} className="flex items-center gap-2 rounded-full border border-[#e7ebe3] bg-white px-3.5 py-2 text-xs font-semibold text-[#627065]"><span className="grid h-6 w-6 place-items-center rounded-full bg-[#edf4eb] text-[10px] font-extrabold text-[#52835a]">{number}</span>{text}</div>)}
          </div>
          <div className="relative mt-11 hidden overflow-hidden rounded-[26px] border border-[#e3e9df] bg-[#e8f0e5] p-5 md:block">
            <div className="absolute -right-10 -top-20 h-56 w-56 rounded-full bg-[#d1e4cc]" />
            <div className="absolute -bottom-28 left-24 h-56 w-56 rounded-full bg-[#d7e8d2]" />
            <div className="relative flex items-center justify-between">
              <div><p className="text-xs font-bold uppercase tracking-[.15em] text-[#64806a]">MULAI DARI SINI</p><p className="font-display mt-2 text-xl font-extrabold text-[#2e4b34]">Jalan pagi, pikiran lega.</p></div>
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-[#52835a] shadow-sm"><Footprints size={22} /></div>
            </div>
            <svg className="relative mt-4 h-[90px] w-full" viewBox="0 0 620 90" fill="none" aria-label="Ilustrasi rute lari"><path d="M4 62C73 62 68 18 143 18s69 47 137 47 67-35 132-35 80 46 126 36 49-41 78-42" stroke="#6D9A70" strokeWidth="4" strokeDasharray="8 8" strokeLinecap="round" /><circle cx="4" cy="62" r="8" fill="#326b45" /><circle cx="616" cy="24" r="8" fill="#cf8654" /><path d="m596 20 20 4-9 17" stroke="#cf8654" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <div className="relative flex justify-between text-[11px] font-semibold text-[#748277]"><span>Stadion Orom</span><span>Udara segar menanti</span><span>Matras</span></div>
          </div>
        </div>
        <div className="mx-auto w-full max-w-[470px]">
          <div className="rounded-[26px] border border-[#e8ece5] bg-white p-6 shadow-[0_22px_70px_#31463110] sm:p-8">
            <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-[#79907d]">SELAMAT DATANG</p><h2 className="font-display mt-2 text-2xl font-extrabold tracking-tight text-[#23372a]">{registering ? "Buat akun baru" : "Masuk ke AlongJogging"}</h2></div><div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#edf5eb] text-[#4c8056]"><Footprints size={21} /></div></div>
            {!registering && <div className="mt-7 grid grid-cols-2 rounded-xl bg-[#f3f5f1] p-1">
              <button onClick={() => setTab("user")} className={`rounded-lg py-2.5 text-sm font-bold transition ${portal === "user" ? "bg-white text-[#356a43] shadow-sm" : "text-[#889289]"}`}><Users size={15} className="mr-1.5 inline" />Pengguna</button>
              <button onClick={() => setTab("admin")} className={`rounded-lg py-2.5 text-sm font-bold transition ${portal === "admin" ? "bg-white text-[#356a43] shadow-sm" : "text-[#889289]"}`}><ShieldCheck size={15} className="mr-1.5 inline" />Admin</button>
            </div>}
            <form onSubmit={submit} className="mt-6 space-y-4">
              {registering && <Field label="Nama lengkap" placeholder="Namamu" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} />}
              <Field label="Email" placeholder="nama@email.com" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
              <Field label="Kata sandi" placeholder="Minimal 8 karakter" type="password" autoComplete={registering ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} />
              {portal === "admin" && <div className="rounded-xl border border-[#f0e4ca] bg-[#fffaf0] px-3.5 py-3 text-xs leading-5 text-[#8b7143]"><ShieldCheck size={14} className="mr-1 inline" />Akses khusus untuk akun dengan peran ADMIN.</div>}
              {portal === "user" && !registering && <div className="rounded-xl bg-[#f4f8f2] px-3.5 py-3 text-xs leading-5 text-[#718074]">Masuk sebagai warga atau petugas pos. Panel akan menyesuaikan peran akunmu.</div>}
              {error && <p role="alert" className="rounded-xl bg-[#fff0ed] px-3.5 py-3 text-sm text-[#b35043]">{error}</p>}
              <Button type="submit" disabled={busy} className="mt-2 w-full py-3">{busy ? "Memproses..." : registering ? "Buat akun gratis" : "Masuk"} <ArrowRight size={16} /></Button>
            </form>
            {portal === "user" && <p className="mt-5 text-center text-sm text-[#7b867d]">{registering ? "Sudah punya akun?" : "Belum bergabung?"} <button className="font-bold text-[#3c7549] hover:underline" onClick={() => { setRegistering(!registering); clearError(); }}>{registering ? "Masuk" : "Daftar gratis"}</button></p>}
            <p className="mt-6 flex items-center justify-center gap-1.5 border-t border-[#edf0eb] pt-5 text-[11px] text-[#939c94]"><ShieldCheck size={13} /> Data akun tersimpan aman di server AlongJogging.</p>
          </div>
          <p className="mt-5 text-center text-[11px] text-[#929b92]">Dengan melanjutkan, kamu menyetujui ketentuan layanan AlongJogging.</p>
        </div>
      </div>
      <footer className="mx-auto flex max-w-[1440px] flex-wrap justify-between gap-3 border-t border-[#e7ebe4] px-5 py-5 text-xs text-[#8b968d] md:px-12"><span>© 2026 AlongJogging Sungailiat</span><span>Gerak sehat, ruang publik terawat.</span></footer>
    </main>
  );
}

function Brand({ compact = false }) {
  return <div className="flex items-center gap-2.5"><div className="grid h-10 w-10 place-items-center rounded-[14px] bg-[#326b45] text-white shadow-[0_7px_16px_#326b4530]"><Footprints size={21} /></div>{!compact && <div><span className="font-display block text-[17px] font-extrabold leading-none tracking-[-.04em] text-[#273b2c]">along<span className="text-[#58875c]">jogging</span></span><span className="mt-1 block text-[9px] font-bold uppercase tracking-[.16em] text-[#9ba49a]">Sungailiat bergerak</span></div>}</div>;
}

function Metric({ icon: Icon, label, value, detail, tint = "green" }) {
  const colors = { green: "bg-[#edf5eb] text-[#4c8056]", orange: "bg-[#fff2e9] text-[#c57d48]", purple: "bg-[#f1effb] text-[#7565a8]", blue: "bg-[#edf3fa] text-[#5b7caa]" };
  return <Panel className="p-4 md:p-5"><div className="flex items-start justify-between"><div className="text-xs font-semibold text-[#829087]">{label}</div><div className={`grid h-9 w-9 place-items-center rounded-xl ${colors[tint]}`}><Icon size={17} /></div></div><p className="font-display mt-4 text-2xl font-extrabold tracking-tight text-[#2c3d31]">{value}</p><p className="mt-1 text-[11px] text-[#8e9990]">{detail}</p></Panel>;
}

const navItems = [
  { id: "home", label: "Beranda", icon: Activity },
  { id: "routes", label: "Rute", icon: Route },
  { id: "map", label: "Peta", icon: Compass },
  { id: "activity", label: "Aktivitas", icon: TrendingUp },
  { id: "community", label: "Album Kite", icon: Users },
  { id: "pos", label: "Pos", icon: Landmark },
  { id: "pos-history", label: "Riwayat Pos", icon: ReceiptText },
  { id: "vip", label: "VIP", icon: Crown },
];

function Dashboard({ user, token, onLogout }) {
  const [profile, setProfile] = useState(user);
  const isVerificationRoute = window.location.pathname.replace(/\/+$/, "") === "/verifikasi-pos";
  const [page, setPage] = useState(isVerificationRoute
    ? user.role === "WARGA" ? "verification-access" : "verify"
    : user.role === "ADMIN" ? "admin" : user.role === "ATTENDANT" ? "attendant" : "home");
  const [routes, setRoutes] = useState([]);
  const [zones, setZones] = useState([]);
  const [facilities, setFacilities] = useState([]);
  const [activityData, setActivityData] = useState({ activities: [], quests: [], pointTransactions: [], bookings: [], membership: user.membership });
  const [overviewLoading, setOverviewLoading] = useState(user.role === "WARGA");
  const [posts, setPosts] = useState([]);
  const [itemsData, setItemsData] = useState({ items: [], membership: null });
  const [adminData, setAdminData] = useState(null);
  const [ads, setAds] = useState([]);
  const [resourcesLoading, setResourcesLoading] = useState(true);
  const [communityLoading, setCommunityLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [popupAd, setPopupAd] = useState(null);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`aj-notifications-read-${user.role}-${user.user_id}`) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [selectedZone, setSelectedZone] = useState(null);
  const [selectedAdvertisement, setSelectedAdvertisement] = useState(null);
  const [weeklyTarget, setWeeklyTarget] = useState(() => Number(localStorage.getItem("aj-weekly-target") || 20));
  const [trackerMode, setTrackerMode] = useState("jogging");
  const [trackerStatus, setTrackerStatus] = useState("idle");
  const [trackerSaving, setTrackerSaving] = useState(false);
  const [trackerMetrics, setTrackerMetrics] = useState({ elapsedSeconds: 0, distanceKm: 0, calories: 0, points: 0 });
  const tracker = useRef({ mode: "jogging", elapsedMs: 0, resumedAt: 0, distanceKm: 0, track: [], lastPoint: null });
  const geoWatch = useRef(null);
  const toastTimer = useRef(null);
  const pageVisits = useRef(0);
  const refreshLock = useRef(false);

  const notify = useCallback((message) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3800);
  }, []);

  const refreshNotifications = useCallback(async () => {
    setNotificationsLoading(true);
    try {
      const result = await request("/notifications", {}, token);
      setNotifications(result.notifications || []);
    } catch (error) { notify(error.message); }
    finally { setNotificationsLoading(false); }
  }, [token, notify]);

  useEffect(() => {
    refreshNotifications();
    const handleRefresh = () => refreshNotifications();
    const handleFocus = () => refreshNotifications();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refreshNotifications();
    }, 15000);
    window.addEventListener("alongjogging:notifications-refresh", handleRefresh);
    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("alongjogging:notifications-refresh", handleRefresh);
      window.removeEventListener("focus", handleFocus);
    };
  }, [refreshNotifications]);

  const markNotificationsRead = (ids) => {
    const next = [...new Set([...readNotificationIds, ...ids])];
    setReadNotificationIds(next);
    localStorage.setItem(`aj-notifications-read-${user.role}-${user.user_id}`, JSON.stringify(next));
  };

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const result = await request("/dashboard", {}, token);
      setActivityData(result);
      setProfile((current) => ({ ...current, point_balance: result.pointBalance, membership: result.membership, vip_badge_active: Boolean(result.membership) }));
    } finally { setOverviewLoading(false); }
  }, [token]);

  const loadCommunity = useCallback(async () => {
    setCommunityLoading(true);
    try { setPosts(await request("/community", {}, token)); }
    finally { setCommunityLoading(false); }
  }, [token]);
  const loadAdmin = useCallback(async () => {
    const [admin, facilityRows] = await Promise.all([
      request("/admin/overview", {}, token),
      request("/facilities"),
    ]);
    setAdminData(admin);
    setFacilities(facilityRows);
    setAds(admin.ads || []);
  }, [token]);
  const refreshApp = useCallback(async (showMessage = true) => {
    if (refreshLock.current) return;
    refreshLock.current = true;
    setBusy(true);
    try {
      const tasks = [refreshNotifications()];
      if (user.role === "WARGA") {
        tasks.push(loadOverview(), loadCommunity(), request("/pos/items", {}, token).then(setItemsData));
        tasks.push(Promise.allSettled([
          request("/routes"),
          request("/zones"),
          request("/facilities"),
          request("/ads"),
        ]).then((results) => {
          const setters = [setRoutes, setZones, setFacilities, setAds];
          results.forEach((result, index) => {
            if (result.status === "fulfilled") setters[index](result.value);
            else notify(result.reason.message);
          });
        }));
      } else if (user.role === "ADMIN") {
        tasks.push(loadAdmin());
      }
      await Promise.all(tasks);
      window.dispatchEvent(new Event("alongjogging:pos-history-refresh"));
      if (showMessage) notify("Data terbaru berhasil dimuat.");
    } catch (reason) {
      notify(`Data belum dapat diperbarui. ${reason.message}`);
    } finally {
      refreshLock.current = false;
      setBusy(false);
    }
  }, [loadAdmin, loadCommunity, loadOverview, notify, refreshNotifications, token, user.role]);
  const loadRouteDetails = useCallback(async (route) => {
    try {
      const details = route.route_path && route.facilities ? route : (await request(`/routes/${route.route_id}`)).route;
      setSelectedRoute(details);
      setSelectedZone(null);
      return details;
    } catch (error) {
      notify(error.message);
      return null;
    }
  }, [notify]);

  useEffect(() => {
    Promise.allSettled([
      request("/routes"),
      request("/zones"),
      request("/facilities"),
      request("/ads"),
    ]).then((results) => {
      const setters = [setRoutes, setZones, setFacilities, setAds];
      results.forEach((result, index) => {
        if (result.status === "fulfilled") setters[index](result.value);
        else notify(result.reason.message);
      });
    }).finally(() => setResourcesLoading(false));
    if (user.role === "WARGA") {
      loadOverview().catch((error) => notify(error.message));
      request("/pos/items", {}, token).then(setItemsData).catch((error) => notify(error.message)).finally(() => setItemsLoading(false));
      loadCommunity().catch((error) => notify(error.message));
    }
    if (user.role === "ADMIN") loadAdmin().catch((error) => notify(error.message));
  }, [user.role, token, notify, loadOverview, loadCommunity, loadAdmin]);

  useEffect(() => {
    const syncWhenVisible = () => {
      if (document.visibilityState === "visible") refreshApp(false);
    };
    const timer = setInterval(syncWhenVisible, 60000);
    document.addEventListener("visibilitychange", syncWhenVisible);
    window.addEventListener("focus", syncWhenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", syncWhenVisible);
      window.removeEventListener("focus", syncWhenVisible);
    };
  }, [refreshApp]);

  useEffect(() => {
    if (trackerStatus !== "running") return undefined;
    const timer = setInterval(() => {
      const current = tracker.current;
      const elapsedSeconds = Math.floor((current.elapsedMs + Date.now() - current.resumedAt) / 1000);
      const caloriesPerKm = { jogging: 62, cycling: 35, walking: 45 }[current.mode];
      setTrackerMetrics({
        elapsedSeconds,
        distanceKm: current.distanceKm,
        calories: Math.round(current.distanceKm * caloriesPerKm),
        points: current.track.length,
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [trackerStatus]);

  useEffect(() => () => {
    if (geoWatch.current !== null) navigator.geolocation?.clearWatch(geoWatch.current);
    clearTimeout(toastTimer.current);
  }, []);

  const premium = Boolean(activityData.membership || user.membership);
  const distanceTotal = activityData.activities.reduce((sum, item) => sum + Number(item.distanceKm || 0), 0);
  const weekDistance = activityData.activities.filter((item) => Date.now() - new Date(item.created_at).getTime() < 7 * 86400000).reduce((sum, item) => sum + Number(item.distanceKm || 0), 0);
  const paceSeries = [...activityData.activities].reverse().map((item, index) => ({ run: `Lari ${index + 1}`, pace: Number(String(item.avgPace || "0").split(":")[0]) + Number(String(item.avgPace || "0").split(":")[1] || 0) / 60 })).filter((item) => item.pace > 0);

  const selectPage = (next) => {
    setPage(next);
    setMobileMenu(false);
    if (user.role === "WARGA" && !premium && ads.length && next !== page && next !== "ad-detail") {
      pageVisits.current += 1;
      if (pageVisits.current % 4 === 0) setPopupAd(ads[(pageVisits.current / 4 - 1) % ads.length]);
    }
  };
  const openAdvertisement = (advertisement) => {
    setSelectedAdvertisement(advertisement);
    setPopupAd(null);
    selectPage("ad-detail");
  };
  const startQuest = async (quest) => {
    try {
      await request(`/quests/${quest.quest_id}/start`, { method: "POST", body: JSON.stringify({}) }, token);
      await loadOverview();
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      notify(`Quest dimulai: ${quest.quest_title}`);
    } catch (error) { notify(error.message); }
  };
  const completeQuest = async (quest) => {
    try {
      await request(`/quests/${quest.quest_id}/complete`, { method: "POST", body: JSON.stringify({}) }, token);
      await loadOverview();
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      notify(`Quest selesai · +${quest.reward_points} poin!`);
    } catch (error) { notify(error.message); }
  };
  const cancelQuest = async (quest) => {
    if (!window.confirm(`Batalkan quest "${quest.quest_title}"? Progres quest ini akan direset dan tidak ada poin yang diberikan.`)) return;
    try {
      await request(`/quests/${quest.quest_id}/cancel`, { method: "POST", body: JSON.stringify({}) }, token);
      await loadOverview();
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      notify(`Quest dibatalkan: ${quest.quest_title}`);
    } catch (error) { notify(error.message); }
  };
  const handleLogout = async () => {
    let quests = activityData.quests;
    if (user.role === "WARGA" && overviewLoading) {
      try { quests = (await request("/dashboard", {}, token)).quests; }
      catch (error) { notify(`Status quest belum dapat diperiksa. ${error.message}`); return; }
    }
    const activeQuests = quests.filter((quest) => quest.started && !quest.completed);
    if (activeQuests.length && !window.confirm(`Kamu masih memiliki ${activeQuests.length} quest aktif. Yakin ingin keluar?`)) return;
    onLogout();
  };
  const saveProfile = async (formData) => {
    const result = await request("/profile", { method: "PATCH", body: formData }, token);
    setProfile((current) => ({ ...current, ...result.user }));
    setProfileOpen(false);
    notify("Profil berhasil diperbarui.");
  };
  const startGpsWatch = () => {
    if (!navigator.geolocation) {
      notify("Perangkat ini tidak mendukung GPS.");
      return false;
    }
    const localHosts = ["localhost", "127.0.0.1", "::1"];
    if (!window.isSecureContext && !localHosts.includes(window.location.hostname)) {
      notify("GPS di HP memerlukan koneksi HTTPS. Gunakan localhost atau buka aplikasi melalui alamat HTTPS.");
      return false;
    }
    geoWatch.current = navigator.geolocation.watchPosition(({ coords }) => {
      if (coords.accuracy > 40) return;
      const current = tracker.current;
      const point = [coords.longitude, coords.latitude];
      if (current.lastPoint) {
        const [x1, y1] = current.lastPoint;
        const [x2, y2] = point;
        const toRadians = (value) => value * Math.PI / 180;
        const a = Math.sin(toRadians(y2 - y1) / 2) ** 2 + Math.cos(toRadians(y1)) * Math.cos(toRadians(y2)) * Math.sin(toRadians(x2 - x1) / 2) ** 2;
        const segmentKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const segmentHours = Math.max(1 / 3600, (coords.timestamp - current.lastPointTime) / 3600000);
        if (segmentKm < 0.005 || segmentKm / segmentHours > 0.05) return;
        current.distanceKm += segmentKm;
      }
      current.lastPoint = point;
      current.lastPointTime = coords.timestamp;
      if (current.track.length < 5000) current.track.push(point);
      const caloriesPerKm = { jogging: 62, cycling: 35, walking: 45 }[current.mode];
      setTrackerMetrics((metrics) => ({
        ...metrics,
        distanceKm: current.distanceKm,
        calories: Math.round(current.distanceKm * caloriesPerKm),
        points: current.track.length,
      }));
    }, () => {
      if (geoWatch.current !== null) navigator.geolocation.clearWatch(geoWatch.current);
      geoWatch.current = null;
      setTrackerStatus("paused");
      tracker.current.elapsedMs += Date.now() - tracker.current.resumedAt;
      notify("Lokasi tidak bisa diakses. Izinkan akses lokasi, periksa GPS, lalu lanjutkan sesi.");
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
    return true;
  };
  const startRun = () => {
    if (trackerSaving) return;
    tracker.current = { mode: trackerMode, elapsedMs: 0, resumedAt: Date.now(), distanceKm: 0, track: [], lastPoint: null, lastPointTime: 0 };
    setTrackerMetrics({ elapsedSeconds: 0, distanceKm: 0, calories: 0, points: 0 });
    if (startGpsWatch()) setTrackerStatus("running");
  };
  const resumeRun = () => {
    tracker.current.resumedAt = Date.now();
    tracker.current.lastPoint = null;
    if (startGpsWatch()) setTrackerStatus("running");
  };
  const pauseRun = () => {
    if (geoWatch.current !== null) navigator.geolocation.clearWatch(geoWatch.current);
    geoWatch.current = null;
    tracker.current.elapsedMs += Date.now() - tracker.current.resumedAt;
    tracker.current.lastPoint = null;
    setTrackerStatus("paused");
  };
  const stopRun = async () => {
    if (trackerSaving) return;
    setTrackerSaving(true);
    const current = tracker.current;
    if (trackerStatus === "running") current.elapsedMs += Date.now() - current.resumedAt;
    if (geoWatch.current !== null) navigator.geolocation.clearWatch(geoWatch.current);
    geoWatch.current = null;
    setTrackerStatus("idle");
    const elapsedSeconds = Math.floor(current.elapsedMs / 1000);
    if (current.track.length < 2 || current.distanceKm < 0.05) {
      setTrackerMetrics({ elapsedSeconds: 0, distanceKm: 0, calories: 0, points: 0 });
      notify("Aktivitas belum cukup jauh untuk disimpan (minimal 50 m).");
      setTrackerSaving(false);
      return;
    }
    const caloriesPerKm = { jogging: 62, cycling: 35, walking: 45 }[current.mode];
    try {
      await request("/activities", { method: "POST", body: JSON.stringify({
        routeId: selectedRoute?.route_id,
        distanceKm: current.distanceKm,
        durationMinutes: Math.max(1, Math.round(elapsedSeconds / 60)),
        activityMode: current.mode,
        calories: Math.round(current.distanceKm * caloriesPerKm),
        track: premium ? current.track : [],
      }) }, token);
      tracker.current = { mode: trackerMode, elapsedMs: 0, resumedAt: 0, distanceKm: 0, track: [], lastPoint: null };
      setTrackerMetrics({ elapsedSeconds: 0, distanceKm: 0, calories: 0, points: 0 });
      await loadOverview();
      notify(premium ? "Aktivitas dan lintasan GPS tersimpan." : "Aktivitas tersimpan. Rekaman lintasan penuh tersedia dengan VIP.");
    } catch (error) { notify(error.message); }
    finally { setTrackerSaving(false); }
  };

  const menu = user.role === "WARGA" ? navItems : user.role === "ADMIN"
    ? [{ id: "admin", label: "Dashboard admin", icon: Settings2 }, { id: "verify", label: "Verifikasi QR Pos", icon: QrCode }]
    : [{ id: "attendant", label: "Panel petugas", icon: TicketCheck }, { id: "verify", label: "Verifikasi QR Pos", icon: QrCode }];

  if (page === "verify" && ["ADMIN", "ATTENDANT"].includes(user.role)) {
    return <div className="min-h-screen bg-[#f5f7f2]">
      <header className="box-border flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-[#e8ece5] bg-white px-4 py-4 sm:px-6 md:px-10">
        <div className="min-w-0 shrink-0"><Brand /></div>
        <div className="flex min-w-0 flex-wrap justify-end gap-2"><Button variant="secondary" aria-label="Refresh aplikasi" title="Refresh aplikasi" className={`min-h-11 shrink-0 ${user.role === "ADMIN" ? "w-11 px-0" : "px-3"}`} onClick={() => refreshApp()} disabled={busy}><RefreshCw size={14} className={busy ? "animate-spin" : ""} />{user.role === "ATTENDANT" && <span>Refresh</span>}</Button><Button variant="secondary" className="min-h-11 shrink-0 px-3" onClick={() => selectPage(user.role === "ADMIN" ? "admin" : "attendant")}><ArrowLeft size={14} /><span className="hidden sm:inline">Kembali ke Panel</span><span className="sm:hidden">Panel</span></Button><Button variant="secondary" className="min-h-11 shrink-0 px-3" onClick={handleLogout}><LogOut size={14} /><span>Keluar</span></Button></div>
      </header>
      <main className="box-border mx-auto w-full min-w-0 max-w-[1000px] px-4 py-6 sm:px-6 md:px-8 md:py-8">
        <div className="mb-5 text-center"><Badge tone="dark"><QrCode size={12} /> VERIFIKASI BOOKING</Badge><h1 className="font-display mt-3 text-2xl font-extrabold text-[#2d4032]">Verifikasi Pos AlongPoint</h1><p className="mt-1 text-sm text-[#859087]">Periksa detail, catat barang, lalu konfirmasi penitipan atau pengambilan.</p></div>
        <PosVerificationPanel token={token} notify={notify} />
      </main>
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 flex max-w-[min(90vw,420px)] items-center gap-2 rounded-xl bg-[#263c2d] px-4 py-3 text-sm font-semibold text-white shadow-xl"><CheckCircle2 size={17} className="shrink-0 text-[#a9d2a7]" />{toast}</div>}
    </div>;
  }

  return (
    <div className="min-h-screen bg-[#f5f7f2]">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col overflow-y-auto border-r border-[#e8ece5] bg-white px-5 py-5 transition-transform lg:translate-x-0 ${mobileMenu ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center justify-between"><Brand /><button className="rounded-lg p-2 text-[#748176] lg:hidden" onClick={() => setMobileMenu(false)}><X size={18} /></button></div>
        <div className="mt-9 rounded-2xl bg-[#f4f7f1] p-3.5"><button type="button" disabled={!["WARGA", "ADMIN"].includes(user.role)} onClick={() => setProfileOpen(true)} className={`flex w-full items-center gap-3 text-left disabled:cursor-default ${["WARGA", "ADMIN"].includes(user.role) ? "rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[#70a47a]" : ""}`} aria-label={["WARGA", "ADMIN"].includes(user.role) ? "Edit profil" : undefined}><Avatar name={profile.full_name} photoUrl={profile.profile_photo_url} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-[#344438]">{profile.full_name}</span><span className="mt-1 block truncate text-[11px] text-[#8b968d]">{profile.profile_title || (user.role === "WARGA" ? "Pelari Sungailiat" : user.role === "ADMIN" ? "Administrator" : "Petugas pos")}</span>{["WARGA", "ADMIN"].includes(user.role) && <span className="mt-1 block truncate text-[10px] text-[#7d8b7f]">@{profile.username || `${user.role === "ADMIN" ? "admin" : "pelari"}${profile.user_id}`}</span>}</span>{["WARGA", "ADMIN"].includes(user.role) && <span className="shrink-0 text-[10px] font-semibold text-[#4c7851]">Edit</span>}</button>
          {premium && <div className="mt-3 flex items-center gap-1.5 border-t border-[#e4eae1] pt-3"><Badge tone="gold"><Crown size={11} /> VIP MEMBER</Badge><span className="truncate text-[10px] text-[#859087]">{activityData.membership?.plan_name || "Akses premium"}</span></div>}
        </div>
        <p className="mb-2 mt-8 px-3 text-[10px] font-extrabold uppercase tracking-[.15em] text-[#a4ada5]">MENU UTAMA</p>
        <nav className="space-y-0.5">{menu.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => selectPage(id)} className={`flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold transition ${page === id ? "bg-[#eaf3e8] text-[#356b44]" : "text-[#77837a] hover:bg-[#f5f7f3]"}`}><Icon size={16} strokeWidth={2} />{label}{page === id && <ChevronRight className="ml-auto" size={14} />}</button>)}</nav>
        <div className="mt-auto">
          {user.role === "WARGA" && <div className="mb-4 rounded-2xl bg-[#263e2e] p-4 text-white"><div className="flex items-center justify-between"><span className="text-xs font-bold">Saldo langkah</span><Wallet size={16} className="text-[#a9c49e}" /></div><p className="font-display mt-2 text-2xl font-extrabold">{Number(profile.point_balance || 0).toLocaleString("id-ID")} <span className="text-xs font-semibold text-[#c2d5bf]">poin</span></p><button onClick={() => selectPage("pos")} className="mt-2 text-[11px] font-bold text-[#c1d9bc] hover:text-white">Gunakan di pos <ArrowRight size={12} className="ml-1 inline" /></button></div>}
          <button onClick={handleLogout} className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-bold text-[#8a938c] hover:bg-[#f5f6f3] hover:text-[#bd5749]"><LogOut size={17} />Keluar</button>
          <div className="mt-3 border-t border-[#edf0eb] px-3 pt-4 text-[10px] text-[#a2aaa3]">© AlongJogging · Sungailiat</div>
        </div>
      </aside>
      {mobileMenu && <button aria-label="Tutup menu" onClick={() => setMobileMenu(false)} className="fixed inset-0 z-30 bg-[#17241a70] lg:hidden" />}
      <div className="lg:pl-[260px]">
        <header className="sticky top-0 z-20 flex min-h-[72px] flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[#e8ece5] bg-[#f9faf7]/90 px-4 py-3 backdrop-blur-md md:px-8">
          <div className="flex min-w-0 items-center gap-3"><button onClick={() => setMobileMenu(true)} className="shrink-0 rounded-lg p-2 text-[#58665a] lg:hidden"><Menu size={19} /></button><div className="min-w-0"><h1 className="font-display truncate text-lg font-extrabold tracking-tight text-[#2d3e32]">{pageTitle(page, user.role)}</h1><p className="hidden text-[11px] text-[#909a91] sm:block">Senang melihatmu bergerak hari ini.</p></div></div>
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            <div className="hidden items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-semibold text-[#758176] shadow-sm sm:flex"><MapPin size={13} className="text-[#5d8a5e" />Sungailiat</div>
            <button type="button" onClick={() => refreshApp()} disabled={busy} aria-label="Refresh aplikasi" title="Refresh aplikasi" className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-[#e7ebe5] bg-white text-[#728074] transition hover:border-[#cbdac8] hover:text-[#4c7851] disabled:opacity-60 ${user.role !== "ATTENDANT" ? "h-10 w-10" : "min-h-11 gap-2 px-3 text-xs font-bold"}`}><RefreshCw size={16} className={busy ? "animate-spin" : ""} />{user.role === "ATTENDANT" && <span>Refresh</span>}</button>
            <div className="relative">
              <button onClick={() => { const next = !notificationOpen; setNotificationOpen(next); if (next) refreshNotifications(); }} aria-label="Notifikasi" aria-expanded={notificationOpen} className="relative grid h-10 w-10 place-items-center rounded-xl border border-[#e7ebe5] bg-white text-[#728074]">
                <Bell size={17} />
                {notifications.filter((item) => !readNotificationIds.includes(item.id)).length > 0 && <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#d97955] px-1 text-[9px] font-extrabold text-white">{Math.min(notifications.filter((item) => !readNotificationIds.includes(item.id)).length, 99)}</span>}
              </button>
              {notificationOpen && <div className="absolute right-0 top-12 z-50 w-[min(90vw,380px)] overflow-hidden rounded-2xl border border-[#e4e9e1] bg-white shadow-[0_18px_50px_#26372b24]">
                <div className="flex items-center justify-between border-b border-[#edf0eb] px-4 py-3">
                  <div><p className="text-sm font-extrabold text-[#344438]">Notifikasi</p><p className="mt-0.5 text-[10px] text-[#909a91]">{notifications.filter((item) => !readNotificationIds.includes(item.id)).length} belum dibaca · status dibaca disimpan di perangkat ini</p></div>
                  <div className="flex items-center gap-2"><button onClick={() => markNotificationsRead(notifications.map((item) => item.id))} disabled={!notifications.some((item) => !readNotificationIds.includes(item.id))} className="text-[10px] font-bold text-[#4c7851] disabled:text-[#aeb6af]">Baca semua</button><button aria-label="Tutup notifikasi" onClick={() => setNotificationOpen(false)} className="rounded-lg p-1 text-[#879188] hover:bg-[#f4f6f2]"><X size={15} /></button></div>
                </div>
                <div className="max-h-[min(65vh,460px)] overflow-y-auto">
                  {notificationsLoading ? <div className="p-5 text-center text-xs text-[#8b968d]">Memuat notifikasi...</div> : notifications.length ? <div className="divide-y divide-[#f0f2ee]">{notifications.map((item) => {
                    const isRead = readNotificationIds.includes(item.id);
                    const Icon = item.kind === "vip" ? Crown : item.kind === "quest" ? Trophy : Landmark;
                    return <div key={item.id} className={`flex gap-3 px-4 py-3 ${isRead ? "bg-white" : "bg-[#f6faf4]"}`}>
                      <div className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${isRead ? "bg-[#f0f2ed] text-[#829087]" : "bg-[#e7f1e4] text-[#4e7a52]"}`}><Icon size={15} /></div>
                      <div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><p className="text-xs font-bold text-[#425247]">{item.title}</p>{!isRead && <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#d97955]" />}</div><p className="mt-1 text-[10px] leading-4 text-[#7d897f]">{item.message}</p><div className="mt-2 flex items-center justify-between gap-2"><span className="text-[9px] text-[#a0a9a1]">{item.created_at ? new Date(item.created_at).toLocaleString("id-ID") : ""}</span>{!isRead && <button onClick={() => markNotificationsRead([item.id])} className="shrink-0 text-[9px] font-bold text-[#4c7851]">Tandai dibaca</button>}</div></div>
                    </div>;
                  })}</div> : <div className="p-6"><EmptyState icon={Bell} title="Belum ada notifikasi" text="Kabar langganan, quest, dan booking akan tampil di sini." /></div>}
                </div>
                <div className="border-t border-[#edf0eb] px-4 py-2 text-[9px] text-[#9aa39b]">Notifikasi tersedia untuk 30 hari terakhir.</div>
              </div>}
            </div>
            {["WARGA", "ADMIN"].includes(user.role) ? <button type="button" onClick={() => setProfileOpen(true)} aria-label="Edit profil" title="Edit profil" className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#70a47a]"><Avatar name={profile.full_name} photoUrl={profile.profile_photo_url} small /></button> : <Avatar name={profile.full_name} photoUrl={profile.profile_photo_url} small />}
            {user.role === "ATTENDANT" && <button onClick={handleLogout} aria-label="Keluar" title="Keluar" className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e7ebe5] bg-white px-3 text-xs font-bold text-[#728074] hover:border-[#edc9c2] hover:text-[#bd5749] sm:text-sm"><LogOut size={16} /><span>Keluar</span></button>}
          </div>
        </header>
        <main className={`box-border mx-auto w-full min-w-0 max-w-[1500px] px-4 py-6 md:px-8 md:py-8 ${user.role === "WARGA" ? "pb-24 lg:pb-8" : ""}`}>
          {user.role === "WARGA" && ads.length > 0 && page !== "ad-detail" && <button type="button" onClick={() => openAdvertisement(ads[0])} className="group mb-7 grid w-full min-w-0 overflow-hidden rounded-[26px] border border-[#e8ede5] bg-[#f7f9f5] text-left shadow-[0_8px_24px_#26372b0a] transition hover:border-[#d8e3d5] hover:shadow-[0_14px_32px_#26372b12] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#70a47a40] sm:grid-cols-[minmax(0,1fr)_minmax(280px,.9fr)]">
            <div className="relative order-1 h-48 overflow-hidden bg-[#e8eee5] sm:order-2 sm:h-60"><AdvertisementMedia ad={ads[0]} autoPlay={ads[0].media_type === "video"} className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.025]" />{ads[0].media_type === "video" && <span className="absolute bottom-3 right-3 rounded-full bg-[#263c2d]/85 px-3 py-1.5 text-[10px] font-semibold text-white">Video</span>}</div>
            <div className="order-2 flex min-w-0 flex-col justify-center p-5 sm:order-1 sm:p-8"><div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-[.14em] text-[#718074]"><span className="inline-flex items-center gap-1.5 text-[#4c7851]"><Sparkles size={12} />Rekomendasi lokal</span><span className="h-1 w-1 rounded-full bg-[#b9c3b8]" /><span>{ads[0].ad_type}</span></div><h2 className="font-display mt-3 break-words text-xl font-bold leading-tight text-[#304234] sm:text-2xl">{ads[0].ad_title}</h2><p className="mt-2 line-clamp-2 max-w-xl text-sm leading-6 text-[#748076]">{ads[0].description || "Kenali informasi dan promo dari mitra lokal Sungailiat."}</p><span className="mt-4 inline-flex w-fit items-center gap-2 text-sm font-bold text-[#3d7149]">Lihat cerita <ArrowRight size={15} className="transition-transform group-hover:translate-x-1" /></span></div>
          </button>}
          {page === "ad-detail" && user.role === "WARGA" && selectedAdvertisement && <AdvertisementDetailPage ad={selectedAdvertisement} onBack={() => selectPage("home")} />}
          {page === "verification-access" && user.role === "WARGA" && <Panel className="mx-auto max-w-[680px] text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#fff3e5] text-[#b37c34]"><ShieldCheck size={23} /></div><h2 className="font-display mt-4 text-xl font-extrabold text-[#354639]">Halaman ini untuk Admin atau Petugas Pos</h2><p className="mt-2 text-sm leading-6 text-[#879188]">Kode booking pada QR sudah tersedia di alamat halaman. Keluar lalu masuk menggunakan akun Admin atau Petugas Pos untuk melihat detail dan mengonfirmasi penitipan.</p><Button className="mt-4" onClick={handleLogout}><LogOut size={14} />Keluar dan pilih akun petugas</Button></Panel>}
          {page === "home" && user.role === "WARGA" && <HomePage user={profile} data={activityData} premium={premium} routes={routes} selectPage={selectPage} loading={overviewLoading} setWeeklyTarget={(value) => { setWeeklyTarget(value); localStorage.setItem("aj-weekly-target", String(value)); }} weeklyTarget={weeklyTarget} onStartQuest={startQuest} onCancelQuest={cancelQuest} trackerStatus={trackerStatus} trackerSaving={trackerSaving} trackerMode={trackerMode} setTrackerMode={setTrackerMode} trackerMetrics={trackerMetrics} onStartRun={startRun} onPauseRun={pauseRun} onResumeRun={resumeRun} onStopRun={stopRun} />}
          {page === "routes" && <RoutesPage routes={routes} facilities={facilities} zones={zones} selectedRoute={selectedRoute} loading={resourcesLoading} onSelect={async (route) => {
            const details = await loadRouteDetails(route);
            if (!details) return [];
            try {
              const profile = await request(`/routes/${route.route_id}/elevation`);
              return profile.elevation;
            } catch (error) { notify(error.message); return []; }
          }} />}
          {page === "map" && <MapPage routes={routes} facilities={facilities} zones={zones} selectedRoute={selectedRoute} selectedZone={selectedZone} loading={resourcesLoading} onSelectRoute={loadRouteDetails} onSelectZone={(zone) => { setSelectedRoute(null); setSelectedZone(zone); }} />}
          {page === "community" && <CommunityPage posts={posts} loading={communityLoading} onLike={async (id) => {
            try { await request(`/community/${id}/like`, { method: "POST" }, token); await loadCommunity(); } catch (error) { notify(error.message); }
          }} onPost={async (formData) => {
            try { await request("/community", { method: "POST", body: formData }, token); await loadCommunity(); notify("Foto berhasil dibagikan ke Album Kite."); } catch (error) { notify(error.message); }
          }} />}
          {page === "activity" && <ActivityPage data={activityData} premium={premium} user={profile} routes={routes} loading={overviewLoading} trackerStatus={trackerStatus} trackerSaving={trackerSaving} trackerMode={trackerMode} setTrackerMode={setTrackerMode} trackerMetrics={trackerMetrics} onStartRun={startRun} onPauseRun={pauseRun} onResumeRun={resumeRun} onStopRun={stopRun} onStartQuest={startQuest} onCancelQuest={cancelQuest} onQuest={completeQuest} onRefresh={loadOverview} />}
          {page === "pos-history" && user.role === "WARGA" && <div className="mx-auto max-w-[1000px] space-y-4"><div><Badge><ReceiptText size={12} /> BOOKING & STRUK</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Riwayat Pos</h2><p className="mt-1 text-sm text-[#859087]">Buka struk, cek status penitipan, atau hapus riwayat yang sudah selesai.</p></div><ActivityBookings bookings={activityData.bookings || []} loading={overviewLoading} token={token} notify={notify} /></div>}
          {page === "pos" && <PosPage data={itemsData} facilities={facilities} user={profile} token={token} loading={itemsLoading} onRefresh={async () => { const [items] = await Promise.all([request("/pos/items", {}, token).then(setItemsData), loadOverview()]); return items; }} notify={notify} />}
          {page === "vip" && <VipPage membership={activityData.membership || profile.membership} trialEligible={activityData.trialEligible} token={token} onRefresh={async () => {
            const result = await request("/auth/me", {}, token);
            await loadOverview();
            return result.user;
          }} onSuccess={(nextUser) => { setProfile(nextUser); window.dispatchEvent(new Event("alongjogging:notifications-refresh")); notify(`Selamat datang, ${nextUser?.full_name || ""}! Keanggotaan VIP sudah aktif.`); }} />}
          {page === "admin" && user.role === "ADMIN" && <AdminPage data={adminData} token={token} onRefresh={loadAdmin} notify={notify} />}
          {page === "attendant" && user.role === "ATTENDANT" && <AttendantPage />}
        </main>
      </div>
      {user.role === "WARGA" && <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#e7ebe4] bg-white/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-1.5 shadow-[0_-8px_24px_#26372b0a] backdrop-blur lg:hidden">
        {navItems.slice(0, 4).map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => selectPage(id)} aria-current={page === id ? "page" : undefined} className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[9px] font-semibold ${page === id ? "text-[#397349]" : "text-[#8b968d]"}`}><Icon size={17} strokeWidth={page === id ? 2.4 : 1.8} /><span>{label}</span></button>)}
        <button type="button" onClick={() => setMobileMenu(true)} aria-label="Buka menu lainnya" className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[9px] font-semibold text-[#8b968d]"><Menu size={17} /><span>Lainnya</span></button>
      </nav>}
      {popupAd && <Modal title="Mitra lokal Sungailiat" onClose={() => setPopupAd(null)}><div className="overflow-hidden rounded-2xl border border-[#edf0eb] bg-[#f7faf5]"><AdvertisementMedia ad={popupAd} controls={popupAd.media_type === "video"} className="max-h-64 w-full object-contain" /><div className="p-4"><div className="flex flex-wrap gap-2"><Badge tone="gold"><Sparkles size={10} />MITRA LOKAL</Badge><Badge tone="gray">{popupAd.ad_type}</Badge></div><h3 className="font-display mt-3 text-xl font-extrabold text-[#344438]">{popupAd.ad_title}</h3><p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-[#7a867b]">{popupAd.description || "Kenali UMKM dan kegiatan lokal yang mendukung ruang gerak sehat di Sungailiat."}</p></div></div><div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setPopupAd(null)}>Nanti saja</Button><Button onClick={() => openAdvertisement(popupAd)}>Lihat detail <ArrowRight size={14} /></Button></div></Modal>}
      {profileOpen && ["WARGA", "ADMIN"].includes(user.role) && <ProfileEditModal user={profile} token={token} onClose={() => setProfileOpen(false)} onSave={saveProfile} />}
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 flex max-w-[min(90vw,420px)] items-center gap-2 rounded-xl bg-[#263c2d] px-4 py-3 text-sm font-semibold text-white shadow-xl"><CheckCircle2 size={17} className="shrink-0 text-[#a9d2a7]" />{toast}</div>}
    </div>
  );
}

function pageTitle(page, role) {
  const titles = { home: "Ringkasan", routes: "Rute joging", map: "Zona & fasilitas", community: "Album Kite", activity: "Aktivitas saya", pos: "Pos fasilitas", "pos-history": "Riwayat Pos", vip: "Keanggotaan VIP", "ad-detail": "Detail iklan", admin: "Dashboard admin", attendant: "Panel petugas pos", verify: "Verifikasi POS", "verification-access": "Verifikasi POS" };
  return titles[page] || (role === "ADMIN" ? "Dashboard admin" : "AlongJogging");
}

function AdvertisementDetailPage({ ad, onBack }) {
  const formatDate = (value) => value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "";
  return <div className="mx-auto max-w-[900px] space-y-4">
    <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-[#657469] transition hover:bg-[#f1f5ef] hover:text-[#326b45]"><ArrowLeft size={16} />Kembali</button>
    <article className="overflow-hidden rounded-[26px] border border-[#e8ede5] bg-white shadow-[0_12px_36px_#26372b0c]">
      <div className={`relative aspect-[16/10] max-h-[480px] overflow-hidden ${ad.media_type === "video" ? "bg-[#18231c]" : "bg-[#e8eee5]"}`}>
        <AdvertisementMedia ad={ad} controls={ad.media_type === "video"} className={`h-full w-full ${ad.media_type === "video" ? "object-contain" : "object-cover"}`} />
        <div className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-white/70 bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-[#45644a] shadow-sm"><Sparkles size={11} />Mitra lokal <span className="text-[#a1aaa0]">·</span>{ad.ad_type}</div>
      </div>
      <div className="p-5 sm:p-8">
        <p className="text-xs font-semibold text-[#8a958b]">{formatDate(ad.start_date)}{ad.end_date ? ` — ${formatDate(ad.end_date)}` : ""}</p>
        <h2 className="font-display mt-2 break-words text-2xl font-bold leading-tight text-[#304234] sm:text-3xl">{ad.ad_title}</h2>
        <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-7 text-[#68756b]">{ad.description || "Informasi dan kabar dari mitra lokal Sungailiat."}</p>
        {ad.target_url && <a href={ad.target_url} target="_blank" rel="noreferrer" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#326b45] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#285c39]">Kunjungi mitra <ArrowRight size={15} /></a>}
      </div>
    </article>
  </div>;
}

function HomePage({ user, data, premium, routes, selectPage, weeklyTarget, setWeeklyTarget, onStartQuest, onCancelQuest, trackerStatus, trackerSaving, trackerMode, setTrackerMode, trackerMetrics, onStartRun, onPauseRun, onResumeRun, onStopRun, loading }) {
  const last = data.activities[0];
  const weeklyProgress = Math.min(100, weeklyTarget ? weekActivity(data.activities) / weeklyTarget * 100 : 0);
  const chartData = [...data.activities].filter((item) => item.activityMode !== "cycling").slice(0, 7).reverse().map((item, index) => ({ name: new Date(item.created_at).toLocaleDateString("id-ID", { weekday: "short" }), km: Number(item.distanceKm || 0), pace: Number(String(item.avgPace || "0").split(":")[0]) + Number(String(item.avgPace || "0").split(":")[1] || 0) / 60 }));
  return <div className="space-y-6">
    <div className="relative overflow-hidden rounded-[25px] bg-[#294530] px-6 py-7 text-white md:px-9 md:py-9">
      <div className="absolute -right-6 -top-24 h-72 w-72 rounded-full border-[44px] border-[#ffffff0b]" /><div className="absolute right-24 top-16 hidden h-44 w-44 rounded-full border border-[#ffffff14] md:block" />
      <div className="relative flex flex-wrap items-end justify-between gap-6"><div><Badge tone="dark"><Sparkles size={11} /> HARI YANG BAIK UNTUK BERGERAK</Badge><h2 className="font-display mt-4 text-3xl font-extrabold tracking-tight md:text-4xl">Halo, {user.full_name.split(" ")[0]} <span className="text-[#b8d5a9]">👋</span></h2><p className="mt-2 max-w-lg text-sm leading-6 text-[#d3dfd1]">Satu langkah kecil hari ini adalah progres besar untuk dirimu. Siap menjelajahi rute baru?</p><div className="mt-5 flex flex-wrap gap-2"><Button variant="primary" className="bg-white !text-[#2e623c] hover:bg-[#f0f5ed]" onClick={() => selectPage("routes")}><Route size={15} />Jelajahi rute</Button><Button variant="secondary" className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => selectPage("activity")}><Plus size={15} />Catat aktivitas</Button></div></div><div className="min-w-[155px] rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur"><p className="text-xs font-semibold text-[#d5e0d2]">MINGGU INI</p><p className="font-display mt-2 text-3xl font-extrabold">{weekActivity(data.activities).toFixed(1)} <span className="text-sm font-bold text-[#cad9c5]">km</span></p><p className="mt-1 text-xs text-[#c5d5c1]">{data.activities.length} sesi tercatat</p></div></div>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric icon={Footprints} label="Total jarak" value={`${data.activities.reduce((sum, activity) => sum + Number(activity.distanceKm || 0), 0).toFixed(1)} km`} detail="Semua sesi lari" tint="green" />
      <Metric icon={Timer} label="Rata-rata pace" value={averagePace(data.activities)} detail="menit / km" tint="orange" />
      <Metric icon={Trophy} label="Saldo poin" value={Number(user.point_balance || 0).toLocaleString("id-ID")} detail="1 poin = Rp1 di pos" tint="purple" />
      <Metric icon={Crown} label="Status member" value={premium ? "VIP aktif" : "Gratis"} detail={premium ? "Fitur premium terbuka" : "Aktivitas dasar selalu gratis"} tint="blue" />
    </div>
    <div className="grid gap-5 xl:grid-cols-[1.45fr_.8fr]">
      <Panel><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-[#314235]">Perjalanan lari</h3><p className="mt-1 text-xs text-[#879188]">Jarak dan pace dari aktivitas terakhirmu</p></div><button onClick={() => selectPage("activity")} className="text-xs font-bold text-[#4a7b50]">Semua aktivitas <ArrowRight size={13} className="ml-1 inline" /></button></div>
        {chartData.length ? <div className="mt-5 h-[245px]"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ left: -20, right: 8, top: 5 }}><defs><linearGradient id="distanceFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#5f9664" stopOpacity={0.22} /><stop offset="95%" stopColor="#5f9664" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#edf0eb" strokeDasharray="4 5" vertical={false} /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "#919b91" }} /><YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#a3aba3" }} /><Tooltip formatter={(value) => [`${Number(value).toFixed(2)} km`, "Jarak"]} contentStyle={{ borderRadius: 12, border: "1px solid #e8ece6", fontSize: 12 }} /><Area type="monotone" dataKey="km" stroke="#57895c" strokeWidth={2.5} fill="url(#distanceFill)" /></AreaChart></ResponsiveContainer></div> : <EmptyState icon={Activity} title="Awali langkah pertamamu" text="Catat lari pertama dan grafik progresmu akan muncul di sini." action={<Button variant="soft" onClick={() => selectPage("activity")}>Catat aktivitas</Button>} />}
      </Panel>
      <Panel><div className="flex items-center justify-between"><div><h3 className="font-display text-base font-extrabold text-[#314235]">Target mingguan</h3><p className="mt-1 text-xs text-[#879188]">Tetapkan target jarak yang realistis</p></div><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eef5eb] text-[#548359]"><TrendingUp size={17} /></div></div>
        <div className="mt-6 flex items-end justify-between"><div><span className="font-display text-3xl font-extrabold text-[#304334]">{weekActivity(data.activities).toFixed(1)}</span><span className="ml-1 text-sm text-[#7f8b81]">/ {weeklyTarget} km</span></div><span className="text-xs font-bold text-[#56845a]">{Math.round(weeklyProgress)}%</span></div><div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[#edf1ea]"><div className="h-full rounded-full bg-[#6a9c67] transition-all" style={{ width: `${weeklyProgress}%` }} /></div>
        <div className="mt-4 flex items-center gap-2"><button aria-label="Kurangi target" onClick={() => setWeeklyTarget(Math.max(5, weeklyTarget - 5))} className="grid h-8 w-8 place-items-center rounded-lg border border-[#e7ebe4] text-[#758176]">−</button><span className="text-xs text-[#879188]">Target {weeklyTarget} km</span><button aria-label="Tambah target" onClick={() => setWeeklyTarget(weeklyTarget + 5)} className="grid h-8 w-8 place-items-center rounded-lg border border-[#e7ebe4] text-[#758176]">+</button></div>
        <div className="mt-6 border-t border-[#edf0eb] pt-4"><p className="text-xs font-bold text-[#5e6d61]">Lari berikutnya?</p><div className="mt-3 flex items-center gap-3 rounded-xl bg-[#f7f9f5] p-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-white text-[#618661] shadow-sm"><Route size={16} /></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#435247]">{routes[0]?.route_name || "Pilih rute pertamamu"}</p><p className="mt-1 text-[10px] text-[#8a958b]">Rute lokal Sungailiat</p></div><button onClick={() => selectPage("routes")} className="grid h-8 w-8 place-items-center rounded-lg bg-white text-[#628566]"><ArrowRight size={15} /></button></div></div>
      </Panel>
    </div>
    <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
      <Panel><div className="flex items-center justify-between"><div><h3 className="font-display text-base font-extrabold text-[#314235]">Aktivitas terbaru</h3><p className="mt-1 text-xs text-[#879188]">Riwayat lari yang tercatat</p></div><button onClick={() => selectPage("activity")} className="text-xs font-bold text-[#4a7b50]">Lihat semua <ArrowRight size={13} className="ml-1 inline" /></button></div>
        {loading ? <EmptyState icon={Footprints} title="Memuat aktivitas" text="Sedang mengambil aktivitas lari terbaru." /> : data.activities.length ? <div className="mt-4 divide-y divide-[#eff1ed]">{data.activities.slice(0, 4).map((item) => <ActivityRow key={item.activity_id} item={item} route={routes.find((route) => Number(route.route_id) === Number(item.route_id))} />)}</div> : <EmptyState icon={Footprints} title="Belum ada aktivitas" text="Setiap lari adalah cerita baru. Catat sesi pertamamu." />}
      </Panel>
      <Panel><div className="flex items-center justify-between"><div><h3 className="font-display text-base font-extrabold text-[#314235]">Quest pilihan</h3><p className="mt-1 text-xs text-[#879188]">Lari sambil kumpulkan poin</p></div><Badge tone="gold"><Zap size={11} />1 poin = Rp1</Badge></div>
        <div className="mt-4 space-y-3">{loading ? <EmptyState icon={Trophy} title="Memuat quest" text="Sedang mengambil status dan progres quest." /> : data.quests.length ? data.quests.slice(0, 3).map((quest) => <div key={quest.quest_id} className="flex items-center gap-3 rounded-xl border border-[#edf0eb] p-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#fff4dc] text-[#b88024]"><Trophy size={16} /></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#455348]">{quest.quest_title}</p><p className="mt-1 text-[10px] text-[#8b968d]">{Number(quest.progress_km || 0)} / {Number(quest.target_distance_km)} km · +{quest.reward_points} poin</p></div>{quest.completed ? <Badge><Check size={10} />Selesai</Badge> : quest.started ? <button onClick={() => onCancelQuest(quest)} className="rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-[#bd5749] hover:bg-[#fff0ed]">Batalkan</button> : <button onClick={() => onStartQuest(quest)} className="rounded-lg bg-[#eaf3e8] px-2.5 py-1.5 text-[10px] font-bold text-[#47774e]">Mulai</button>}</div>) : <EmptyState icon={Trophy} title="Quest belum tersedia" text="Quest baru akan tampil di sini." />}</div>
        <button onClick={() => selectPage("activity")} className="mt-4 w-full rounded-xl bg-[#f4f7f2] py-2.5 text-xs font-bold text-[#547c58] hover:bg-[#eaf2e8]">Lihat semua quest <ArrowRight size={13} className="ml-1 inline" /></button>
      </Panel>
    </div>
    <ActivityTracker premium={premium} mode={trackerMode} setMode={setTrackerMode} status={trackerStatus} saving={trackerSaving} metrics={trackerMetrics} onStart={onStartRun} onPause={onPauseRun} onResume={onResumeRun} onFinish={onStopRun} />
  </div>;
}

function ActivityTracker({ premium, mode, setMode, status, saving, metrics, onStart, onPause, onResume, onFinish }) {
  const elapsed = `${String(Math.floor(metrics.elapsedSeconds / 3600)).padStart(2, "0")}:${String(Math.floor(metrics.elapsedSeconds / 60) % 60).padStart(2, "0")}:${String(metrics.elapsedSeconds % 60).padStart(2, "0")}`;
  const pace = metrics.distanceKm > 0 ? metrics.elapsedSeconds / 60 / metrics.distanceKm : 0;
  const speed = metrics.elapsedSeconds > 0 ? metrics.distanceKm / (metrics.elapsedSeconds / 3600) : 0;
  const paceText = pace > 0 ? `${Math.floor(pace)}:${String(Math.round((pace % 1) * 60)).padStart(2, "0")}` : "—";
  const names = { jogging: "Jogging", cycling: "Bersepeda", walking: "Jalan kaki" };
  const icons = { jogging: Footprints, cycling: Bike, walking: Navigation };
  const Icon = icons[mode];
  const active = status !== "idle";
  return <section className="overflow-hidden rounded-[22px] border border-[#e4ebe1] bg-white shadow-[0_6px_24px_#26372b08]">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf0eb] px-4 py-4 sm:px-5">
      <div className="flex items-center gap-3"><div className={`grid h-10 w-10 place-items-center rounded-xl ${status === "running" ? "bg-[#eaf3e8] text-[#3d7848]" : "bg-[#f3f5f1] text-[#718074]"}`}><Icon size={19} /></div><div><h3 className="text-sm font-extrabold text-[#314235]">Pelacak aktivitas</h3><p className="text-[10px] text-[#89948b]">{status === "running" ? "Sedang merekam GPS" : status === "paused" ? "Sesi dijeda" : "Pilih aktivitas lalu mulai bergerak"}</p></div></div>
      {status === "idle" && <div className="flex rounded-xl bg-[#f4f6f2] p-1">{Object.entries(names).map(([key, label]) => {
        const ModeIcon = icons[key];
        return <button key={key} type="button" onClick={() => setMode(key)} className={`flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-bold transition ${mode === key ? "bg-white text-[#397349] shadow-sm" : "text-[#7f8a80]"}`}><ModeIcon size={13} />{label}</button>;
      })}</div>}
    </div>
    <div className="grid grid-cols-2 divide-x divide-y divide-[#edf0eb] sm:grid-cols-4 sm:divide-y-0">
      <div className="px-4 py-4 sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#98a198]">Durasi</p><p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#2e4033]">{elapsed}</p></div>
      <div className="px-4 py-4 sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#98a198]">Jarak</p><p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-[#2e4033]">{metrics.distanceKm.toFixed(2)} <span className="text-xs font-semibold">km</span></p></div>
      <div className="px-4 py-4 sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#98a198]">{mode === "cycling" ? "Kecepatan" : "Pace"}</p><p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-[#2e4033]">{mode === "cycling" ? <>{speed.toFixed(1)} <span className="text-xs font-semibold">km/j</span></> : <>{paceText} <span className="text-xs font-semibold">/km</span></>}</p></div>
      <div className="px-4 py-4 sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#98a198]">Kalori · estimasi</p><p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-[#2e4033]">{metrics.calories} <span className="text-xs font-semibold">kcal</span></p></div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0eb] bg-[#fbfcfa] px-4 py-3 sm:px-5">
      <p className="text-[10px] text-[#879188]">{active && !premium ? "Lintasan GPS penuh tersimpan khusus VIP." : active ? `${metrics.points} titik GPS · rekaman lintasan aktif` : "Pace, kecepatan, dan kalori dihitung dari GPS."}</p>
      <div className="flex flex-wrap gap-2">{status === "idle" ? <Button disabled={saving} onClick={onStart}><Icon size={15} />{saving ? "Menyimpan..." : `Mulai ${names[mode].toLowerCase()}`}</Button> : <>{status === "running" ? <Button variant="secondary" onClick={onPause}><span className="text-sm">Ⅱ</span>Jeda</Button> : <Button variant="soft" onClick={onResume}><Navigation size={14} />Lanjutkan</Button>}<Button variant="danger" disabled={saving} onClick={onFinish}>{saving ? "Menyimpan..." : "Selesai"}</Button></>}</div>
    </div>
  </section>;
}

function weekActivity(activities) {
  return activities.filter((item) => Date.now() - new Date(item.created_at).getTime() < 7 * 86400000).reduce((sum, item) => sum + Number(item.distanceKm || 0), 0);
}

function averagePace(activities) {
  const valid = activities.filter((item) => item.activityMode !== "cycling" && item.avgPace && Number(item.distanceKm) > 0);
  if (!valid.length) return "—";
  const pace = valid.reduce((sum, item) => sum + Number(String(item.avgPace).split(":")[0]) + Number(String(item.avgPace).split(":")[1] || 0) / 60, 0) / valid.length;
  return `${Math.floor(pace)}:${String(Math.round((pace % 1) * 60)).padStart(2, "0")}`;
}

function ActivityRow({ item, route }) {
  const mode = item.activityMode || "jogging";
  const Icon = mode === "cycling" ? Bike : mode === "walking" ? Navigation : Footprints;
  const label = { jogging: "Jogging", cycling: "Bersepeda", walking: "Jalan kaki" }[mode];
  const paceOrSpeed = mode === "cycling" ? `${item.avgSpeedKmh || "—"} km/j` : `pace ${item.avgPace || "—"}`;
  return <div className="flex items-center gap-3 py-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eef5eb] text-[#58865b]"><Icon size={16} /></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#465449]">{route?.route_name || label}</p><p className="mt-1 text-[10px] text-[#919b92]">{new Date(item.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short" })} · {paceOrSpeed}</p></div><div className="text-right"><p className="text-sm font-extrabold text-[#405342]">{Number(item.distanceKm || 0).toFixed(1)} km</p><p className="mt-1 text-[10px] text-[#929c93]">{item.durationMinutes || 0} menit</p></div></div>;
}

function EmptyState({ icon: Icon = Activity, title, text, action }) {
  return <div className="flex min-h-[150px] flex-col items-center justify-center py-7 text-center"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f1f5ef] text-[#6e9470]"><Icon size={20} /></div><p className="mt-3 text-sm font-bold text-[#58665a]">{title}</p><p className="mt-1 max-w-xs text-xs leading-5 text-[#89948b]">{text}</p>{action && <div className="mt-3">{action}</div>}</div>;
}

function CopyCodeButton({ code, notify, label = "Salin kode" }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      notify("Kode berhasil disalin.");
    } catch {
      notify("Tidak dapat menyalin otomatis. Pilih dan salin kodenya secara manual.");
    }
  };
  return <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-lg border border-[#e4e9e1] bg-white px-2 py-1.5 text-[10px] font-bold text-[#607261] hover:bg-[#f4f7f2]"><Copy size={12} />{label}</button>;
}

function BookingCountdown({ expiresAt }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const expiry = new Date(String(expiresAt).replace(" ", "T")).getTime();
  const seconds = Math.max(0, Math.floor((expiry - now) / 1000));
  if (!Number.isFinite(expiry) || seconds <= 0) return <span className="text-[#bd5749]">Kedaluwarsa</span>;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return <span>{hours}j {String(minutes).padStart(2, "0")}m {String(remainingSeconds).padStart(2, "0")}d</span>;
}

function BookingQRCode({ value, size = 192, title = "QR booking", action = "deposit", bookingCode = "" }) {
  if (!value) return null;
  return <div className="inline-flex rounded-xl bg-white p-3">
    <QRCodeSVG
      value={bookingVerificationUrl(value, action, bookingCode)}
      size={size}
      level="H"
      includeMargin
      marginSize={4}
      bgColor="#ffffff"
      fgColor="#111111"
      title={title}
      className="block h-auto max-w-full"
      style={{ shapeRendering: "crispEdges" }}
    />
  </div>;
}

function PickupQRCodeCard({ code, bookingCode, size = 168 }) {
  if (!code) return null;
  return <div className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-[#e5ebe2] bg-white p-3">
    <BookingQRCode value={code} action="pickup" bookingCode={bookingCode} size={size} title="QR Kode Pengambilan" />
    <div><p className="text-xs font-extrabold text-[#3d6845]">QR Pengambilan</p><p className="mt-1 text-[10px] text-[#7b887d]">Pindai untuk membuka verifikasi barang kembali.</p><p className="mt-2 font-mono text-lg font-extrabold tracking-[.18em] text-[#344438]">{code}</p></div>
  </div>;
}

function ReceiptModal({ receipt, onClose, notify }) {
  const isCompleted = receipt.status === "completed";
  const receiptCode = isCompleted ? `AJ-${receipt.booking_id}` : receipt.qr_code || receipt.storage_code || receipt.pickup_code || String(receipt.booking_id);
  const statusLabels = { booked: "Menunggu penitipan", checked_in: "Sedang Dititipkan", completed: "Sudah Diambil", cancelled: "Dibatalkan", expired: "Kedaluwarsa" };
  const quotaUsed = Boolean(receipt.used_sub_quota);
  const isStorage = receipt.item_type === "storage";
  const vipAtBooking = Number(receipt.is_vip_priority) === 1;
  const hasCheckedIn = ["checked_in", "completed"].includes(receipt.status);
  const storageTariffLabel = quotaUsed
    ? "Gratis (Kuota VIP digunakan)"
    : vipAtBooking
      ? "Tarif Member VIP (Kuota gratis 6x habis)"
      : "Tarif Penitipan Normal";
  return <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#16231a85] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <style>{`@media print { @page { margin: 12mm; } body * { visibility: hidden !important; } .receipt-print-root, .receipt-print-root * { visibility: visible !important; } .receipt-print-root { position: fixed !important; inset: 0 !important; width: 100% !important; max-width: none !important; max-height: none !important; overflow: visible !important; border: 0 !important; box-shadow: none !important; } .receipt-actions { display: none !important; } }`}</style>
    <section className="receipt-print-root max-h-[92vh] w-full max-w-[500px] overflow-y-auto rounded-2xl border border-[#e8ece5] bg-white p-5 shadow-2xl sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-dashed border-[#dfe6dc] pb-5"><div className="min-w-0 flex-1"><Brand /><p className="mt-3 text-[10px] font-bold uppercase tracking-[.14em] text-[#89948b]">Sungailiat · Bukti booking pos</p></div><Badge tone={receipt.status === "completed" ? "green" : receipt.status === "booked" ? "gold" : "gray"}>{statusLabels[receipt.status] || receipt.status}</Badge></div>
      <div className="py-5 text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#eef5eb] text-[#518157]"><ReceiptText size={23} /></div><h2 className="font-display mt-3 text-xl font-extrabold text-[#344438]">Struk AlongJogging</h2><p className="mt-1 text-xs text-[#879188]">{new Date(String(receipt.created_at).replace(" ", "T")).toLocaleString("id-ID")}</p></div>
      <div className="rounded-xl bg-[#f6f8f4] p-3 text-center"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#89948b]">Nomor struk / referensi</p><p className="mt-1 break-all text-sm font-extrabold text-[#3d6845]">{receiptCode}</p><p className="mt-1 text-[10px] text-[#89948b]">Booking AJ-{receipt.booking_id}</p></div>
      <div className="my-4 flex flex-wrap items-start justify-between gap-2 border-b border-dashed border-[#dfe6dc] pb-4"><div className="min-w-0 flex-1"><p className="break-words text-sm font-bold text-[#445448]">{receipt.item_name}</p><p className="mt-1 break-words text-xs text-[#879188]">{receipt.facility_name} · {posCategoryLabel(receipt.item_type)}</p></div><p className="shrink-0 text-sm font-bold text-[#45584a]">{currency(receipt.original_price_idr)}</p></div>
      <div className="space-y-2.5 text-xs">
        {isStorage ? <>
          <div className="flex justify-between gap-4 text-[#718075]"><span>{storageTariffLabel}</span><span>{currency(receipt.original_price_idr)}</span></div>
          {quotaUsed && <div className="flex justify-between gap-4 text-[#4c8056]"><span>Potongan kuota VIP</span><span>−{currency(receipt.original_price_idr)}</span></div>}
          {!quotaUsed && vipAtBooking && Number(receipt.discount_idr) > 0 && <div className="flex justify-between gap-4 text-[#4c8056]"><span>Potongan member VIP</span><span>−{currency(receipt.discount_idr)}</span></div>}
        </> : <>
          <div className="flex justify-between gap-4 text-[#718075]"><span>Subtotal</span><span>{currency(receipt.original_price_idr)}</span></div>
          {Number(receipt.discount_idr) > 0 && <div className="flex justify-between gap-4 text-[#4c8056]"><span>Diskon VIP ({Number(receipt.equipment_discount_pct)}%)</span><span>−{currency(receipt.discount_idr)}</span></div>}
        </>}
        {Number(receipt.points_used) > 0 && <div className="flex justify-between gap-4 text-[#4c8056]"><span>Poin ditukar (1 poin = Rp1)</span><span>−{currency(receipt.points_used)}</span></div>}
        <div className="flex justify-between gap-4 text-[#718075]"><span>Metode pembayaran</span><span className="font-bold uppercase">{receipt.payment_method}</span></div>
        <div className="flex justify-between gap-4 border-t border-dashed border-[#dfe6dc] pt-3 text-sm font-extrabold text-[#344438]"><span>Total bayar</span><span>{currency(receipt.final_cash_idr)}</span></div>
      </div>
      <div className="mt-4 rounded-xl border border-[#edf0eb] p-3 text-[11px] text-[#7b887d]">
        {!isCompleted && receipt.qr_code && <p className="break-all"><strong className="text-[#536357]">Kode QR:</strong> {receipt.qr_code}</p>}
        {hasCheckedIn && receipt.deposited_items && <p className="mt-2 whitespace-pre-wrap break-words"><strong className="text-[#536357]">Daftar barang yang dititipkan:</strong> {receipt.deposited_items}</p>}
        {hasCheckedIn && receipt.storage_code && <p className="mt-1 break-all"><strong className="text-[#536357]">Kode Penitipan:</strong> {receipt.storage_code}</p>}
        {hasCheckedIn && receipt.pickup_code && <p className="mt-1 break-all"><strong className="text-[#536357]">Kode Pengambilan:</strong> {receipt.pickup_code}</p>}
        {hasCheckedIn && receipt.ticket_code && !receipt.storage_code && <p className="mt-1 break-all"><strong className="text-[#536357]">Kode tiket lama:</strong> {receipt.ticket_code}</p>}
        {receipt.expires_at && <p className="mt-1"><strong className="text-[#536357]">Berlaku sampai:</strong> {new Date(String(receipt.expires_at).replace(" ", "T")).toLocaleString("id-ID")}</p>}
        {receipt.checked_in_at && <p className="mt-1"><strong className="text-[#536357]">Jam Nitip:</strong> {new Date(String(receipt.checked_in_at).replace(" ", "T")).toLocaleString("id-ID")}</p>}
        {receipt.completed_at && <p className="mt-1"><strong className="text-[#536357]">Jam Ambil:</strong> {new Date(String(receipt.completed_at).replace(" ", "T")).toLocaleString("id-ID")}</p>}
        {isStorage && vipAtBooking && receipt.remaining_storage_quota !== null && <p className="mt-1"><strong className="text-[#536357]">Sisa kuota VIP:</strong> {receipt.remaining_storage_quota} dari {VIP_FREE_STORAGE_QUOTA} kali</p>}
      </div>
      {!isCompleted && receipt.qr_code && <div className="mt-4 flex justify-center"><BookingQRCode value={receipt.qr_code} size={200} title="QR referensi booking" /></div>}
      {receipt.status === "checked_in" && receipt.pickup_code && <div className="mt-5 rounded-xl border border-[#e5ebe2] bg-[#f7faf5] p-3 text-center"><p className="text-xs font-extrabold text-[#3d6845]">QR Pengambilan</p><p className="mt-1 text-[10px] text-[#7b887d]">Pindai untuk membuka verifikasi barang kembali.</p><div className="mt-2 flex justify-center"><BookingQRCode value={receipt.pickup_code} action="pickup" bookingCode={receipt.qr_code} size={220} title="QR Kode Pengambilan" /></div><p className="break-all font-mono text-lg font-extrabold tracking-[.18em] text-[#344438]">{receipt.pickup_code}</p></div>}
      <div className="receipt-actions mt-5 flex flex-wrap justify-end gap-2">{!isCompleted && <CopyCodeButton code={receiptCode} notify={notify} label="Salin kode struk" />}<Button variant="secondary" onClick={() => window.print()}><Printer size={14} />Cetak / Simpan PDF</Button><Button onClick={onClose}>Tutup</Button></div>
    </section>
  </div>;
}

function ActivityBookings({ bookings, loading, token, notify }) {
  const [code, setCode] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState(bookings || []);
  const [historyLoading, setHistoryLoading] = useState(loading);
  const [historyRefreshing, setHistoryRefreshing] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const loadHistory = useCallback(async () => {
    try {
      const result = await request("/pos/history", {}, token);
      setHistory(result.bookings || []);
      setHistoryError("");
      return true;
    } catch (reason) {
      setHistoryError(reason.message);
      return false;
    } finally {
      setHistoryLoading(false);
    }
  }, [token]);
  useEffect(() => {
    loadHistory();
    const timer = setInterval(loadHistory, 10000);
    const handleFocus = () => loadHistory();
    const handleRefresh = () => loadHistory();
    window.addEventListener("focus", handleFocus);
    window.addEventListener("alongjogging:pos-history-refresh", handleRefresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("alongjogging:pos-history-refresh", handleRefresh);
    };
  }, [loadHistory]);
  const lookup = async (value) => {
    const lookupCode = String(value || "").trim();
    if (!lookupCode) return setError("Masukkan kode QR, tiket, atau ID booking.");
    setBusy(true); setError("");
    try {
      const result = await request(`/pos/receipts?code=${encodeURIComponent(lookupCode)}`, {}, token);
      setReceipt(result.receipt);
    } catch (reason) { setError(reason.message); } finally { setBusy(false); }
  };
  const deleteHistory = async (booking) => {
    if (!window.confirm(`Hapus riwayat booking #${booking.booking_id}? Tindakan ini tidak dapat dibatalkan.`)) return;
    setDeletingId(booking.booking_id);
    try {
      await request(`/pos/history/${booking.booking_id}`, { method: "DELETE" }, token);
      setHistory((current) => current.filter((entry) => entry.booking_id !== booking.booking_id));
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      notify("Riwayat booking dihapus.");
    } catch (reason) {
      notify(reason.message);
    } finally {
      setDeletingId(null);
    }
  };
  const refreshHistory = async () => {
    setHistoryRefreshing(true);
    const refreshed = await loadHistory();
    setHistoryRefreshing(false);
    if (refreshed) notify("Riwayat Pos berhasil diperbarui.");
    else notify("Riwayat Pos belum dapat diperbarui.");
  };
  return <>
    <Panel><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#edf5eb] text-[#54845b]"><ReceiptText size={18} /></div><div className="min-w-0"><h3 className="font-display font-extrabold text-[#38493c]">Riwayat Pos & bukti struk</h3><p className="mt-1 text-xs text-[#89948b]">Status booking dan kode penitipan/pengambilan diperbarui otomatis.</p></div></div><Button variant="secondary" disabled={historyRefreshing} onClick={refreshHistory}><RefreshCw size={14} className={historyRefreshing ? "animate-spin" : ""} />{historyRefreshing ? "Memuat..." : "Refresh riwayat"}</Button></div>
      <form onSubmit={(event) => { event.preventDefault(); lookup(code); }} className="mt-4 flex flex-col gap-2 sm:flex-row"><input value={code} onChange={(event) => setCode(event.target.value)} placeholder="QR, Kode Penitipan, Kode Pengambilan, atau ID booking" aria-label="Kode QR, penitipan, pengambilan, atau ID booking" className="min-w-0 flex-1 rounded-xl border border-[#e4e9e1] px-3 py-2.5 text-sm outline-none focus:border-[#79a17b]" /><Button type="submit" disabled={busy}><Search size={14} />{busy ? "Mencari..." : "Buka struk"}</Button></form>
      {error && <p role="alert" className="mt-2 text-xs text-[#b35043]">{error}</p>}
      {historyError && <p role="alert" className="mt-2 text-xs text-[#b35043]">Riwayat belum dapat diperbarui: {historyError}</p>}
      {historyLoading ? <EmptyState icon={QrCode} title="Memuat riwayat pos" text="Sedang mengambil booking dan status terbaru." /> : history.length ? <div className="mt-4 space-y-3">{history.map((booking) => {
        const completed = booking.status === "completed";
        const terminal = ["completed", "cancelled", "expired"].includes(booking.status);
        const hasCheckedIn = ["checked_in", "completed"].includes(booking.status);
        return <div key={booking.booking_id} className="flex min-w-0 flex-col gap-3 rounded-xl bg-[#f7f9f5] p-3 sm:flex-row sm:items-center">
          {!completed && <BookingQRCode value={booking.qr_code} size={144} title={`QR booking ${booking.item_name}`} />}
          {completed && <div className="grid min-h-28 min-w-28 shrink-0 place-items-center rounded-xl bg-[#e9f3e7] px-3 text-center text-[10px] font-bold text-[#46764d]"><CheckCircle2 size={20} /><span>QR tidak aktif</span></div>}
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="max-w-full break-words text-xs font-bold text-[#4b594d]">{booking.item_name}</p><Badge tone={booking.status === "booked" ? "gold" : ["checked_in", "completed"].includes(booking.status) ? "green" : "gray"}>{bookingStatusLabel(booking.status)}</Badge></div><p className="mt-1 break-words text-[10px] text-[#879188]">{booking.facility_name} · {currency(booking.final_cash_idr)}</p>{!completed && <p className="mt-1 break-all text-[10px] text-[#69806b]">{booking.qr_code}</p>}{booking.status === "booked" && <p className="mt-1 text-[10px] text-[#89948b]">Sisa waktu QR: <BookingCountdown expiresAt={booking.expires_at} /></p>}{booking.checked_in_at && <p className="mt-2 text-[10px] text-[#617063]"><strong>Jam Nitip:</strong> {new Date(String(booking.checked_in_at).replace(" ", "T")).toLocaleString("id-ID")}</p>}{completed && <p className="mt-1 text-[10px] font-extrabold text-[#46764d]">Sudah Diambil · Jam Ambil: {new Date(String(booking.completed_at).replace(" ", "T")).toLocaleString("id-ID")}</p>}{hasCheckedIn && booking.deposited_items && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-white p-2 text-[10px] text-[#617063]"><strong>Barang dititipkan:</strong> {booking.deposited_items}</p>}{hasCheckedIn && booking.storage_code && <p className="mt-1 break-all text-[10px] font-bold text-[#48754d]">Kode Penitipan: {booking.storage_code}</p>}{hasCheckedIn && booking.pickup_code && <p className="mt-1 break-all text-[10px] font-bold text-[#48754d]">Kode Pengambilan: {booking.pickup_code}</p>}</div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">{!completed && <CopyCodeButton code={booking.qr_code} notify={notify} label="Salin QR" />}{hasCheckedIn && booking.storage_code && <CopyCodeButton code={booking.storage_code} notify={notify} label="Salin penitipan" />}{hasCheckedIn && booking.pickup_code && <CopyCodeButton code={booking.pickup_code} notify={notify} label="Salin pengambilan" />}<Button variant="soft" onClick={() => lookup(booking.qr_code)}><ReceiptText size={13} />Lihat struk</Button>{terminal && <Button variant="secondary" disabled={deletingId === booking.booking_id} onClick={() => deleteHistory(booking)}>{deletingId === booking.booking_id ? "Menghapus..." : "Hapus riwayat"}</Button>}</div>
          {booking.status === "checked_in" && booking.pickup_code && <PickupQRCodeCard code={booking.pickup_code} bookingCode={booking.qr_code} />}
        </div>;
      })}</div> : <EmptyState icon={QrCode} title="Belum ada riwayat booking" text="Booking yang dibuat di pos akan muncul di sini beserta status dan kode-kodenya." />}
    </Panel>
    {receipt && <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} notify={notify} />}
  </>;
}

function useLivePosition() {
  const [position, setPosition] = useState(null);
  const [locationError, setLocationError] = useState("");
  useEffect(() => {
    if (!navigator.geolocation) {
      setLocationError("Perangkat tidak mendukung lokasi langsung.");
      return undefined;
    }
    const localHosts = ["localhost", "127.0.0.1", "::1"];
    if (!window.isSecureContext && !localHosts.includes(window.location.hostname)) {
      setLocationError("Lokasi langsung memerlukan HTTPS atau localhost.");
      return undefined;
    }
    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (coords.accuracy > 100) return;
        setPosition([coords.longitude, coords.latitude]);
        setLocationError("");
      },
      () => setLocationError("Izinkan akses lokasi agar daftar dapat diurutkan dari posisi terdekat."),
      { enableHighAccuracy: false, maximumAge: 10000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);
  return { position, locationError };
}

function nearestDistanceMeters(origin, coordinates) {
  if (!origin || !coordinates) return null;
  const points = Array.isArray(coordinates[0]) ? coordinates : [coordinates];
  const earthRadius = 6371000;
  const radians = Math.PI / 180;
  const referenceLatitude = Number(origin[1]) * radians;
  const project = ([longitude, latitude]) => [
    Number(longitude) * radians * earthRadius * Math.cos(referenceLatitude),
    Number(latitude) * radians * earthRadius,
  ];
  const userPoint = project(origin);
  const projectedPoints = points.map(project).filter((point) => point.every(Number.isFinite));
  if (!projectedPoints.length) return null;
  let minimum = Infinity;
  const distanceTo = (point) => Math.hypot(point[0] - userPoint[0], point[1] - userPoint[1]);
  projectedPoints.forEach((point) => { minimum = Math.min(minimum, distanceTo(point)); });
  for (let index = 1; index < projectedPoints.length; index += 1) {
    const start = projectedPoints[index - 1];
    const end = projectedPoints[index];
    const deltaX = end[0] - start[0];
    const deltaY = end[1] - start[1];
    const lengthSquared = deltaX * deltaX + deltaY * deltaY;
    if (!lengthSquared) continue;
    const projection = Math.max(0, Math.min(1, ((userPoint[0] - start[0]) * deltaX + (userPoint[1] - start[1]) * deltaY) / lengthSquared));
    minimum = Math.min(minimum, distanceTo([start[0] + projection * deltaX, start[1] + projection * deltaY]));
  }
  return Number.isFinite(minimum) ? Math.round(minimum) : null;
}

function sortNearby(items, origin, getCoordinates) {
  return items.map((item, index) => ({
    item,
    index,
    distance: nearestDistanceMeters(origin, getCoordinates(item)),
  })).sort((first, second) => {
    if (first.distance === null && second.distance !== null) return 1;
    if (second.distance === null && first.distance !== null) return -1;
    if (first.distance === null) return first.index - second.index;
    return first.distance - second.distance || first.index - second.index;
  }).map(({ item, distance }) => ({ ...item, nearbyDistanceMeters: distance }));
}

function nearbyDistanceLabel(distance) {
  if (!Number.isFinite(distance)) return "";
  return distance < 1000 ? `${distance} m` : `${(distance / 1000).toFixed(1)} km`;
}

function NearbyRow({ icon: Icon, title, subtitle, distance, selected = false, onSelect, onFocus }) {
  return <div className={`flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-2 ${selected ? "bg-[#eaf3e8]" : "bg-[#f7f9f5]"}`}>
    <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2 text-left">
      <Icon size={14} className="shrink-0 text-[#5b805e]" />
      <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-[#4a584c]">{title}</span><span className="mt-0.5 block truncate text-[9px] text-[#8e988f]">{subtitle}</span></span>
    </button>
    {distance && <span className="shrink-0 text-[9px] font-semibold text-[#4c7851]">{distance}</span>}
    {onFocus && <button type="button" onClick={onFocus} className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-[#e5ebe2] bg-white text-[#5a815d]" aria-label={`Fokus ke peta: ${title}`} title="Fokus ke peta"><Crosshair size={12} /></button>}
  </div>;
}

function ListDisclosure({ open, onToggle, total }) {
  if (total <= 2) return null;
  return <button type="button" onClick={onToggle} aria-expanded={open} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-bold text-[#4c7851] transition hover:bg-[#f1f6ef]">
    {open ? "Tampilkan 2 saja" : `Lihat semua (${total})`}<ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
  </button>;
}

function RoutesPage({ routes, facilities, zones, selectedRoute, loading, onSelect }) {
  const [difficulty, setDifficulty] = useState("Semua");
  const [distance, setDistance] = useState("Semua");
  const [query, setQuery] = useState("");
  const [showAllRoutes, setShowAllRoutes] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [mapMode, setMapMode] = useState("standard");
  const [elevation, setElevation] = useState([]);
  const [selectedFacility, setSelectedFacility] = useState(null);
  const { position: userPosition, locationError } = useLivePosition();
  const filtered = useMemo(() => routes.filter((route) => {
    const km = Number(route.distance_km) || distanceOf(route);
    const difficultyMatch = difficulty === "Semua" || route.difficulty_level.toLowerCase().includes(difficulty.toLowerCase());
    const distanceMatch = distance === "Semua" || distance === "< 3 km" && km < 3 || distance === "3–5 km" && km >= 3 && km <= 5 || distance === "> 5 km" && km > 5;
    return difficultyMatch && distanceMatch && route.route_name.toLowerCase().includes(query.toLowerCase());
  }), [routes, difficulty, distance, query]);
  const nearbyRoutes = useMemo(() => sortNearby(filtered, userPosition, (route) => route.route_path?.coordinates || []), [filtered, userPosition]);
  const visibleRoutes = showAllRoutes ? nearbyRoutes : nearbyRoutes.slice(0, 2);
  const geometry = selectedRoute?.route_path?.coordinates || [];
  const { coordinate: cursor, coordinates: progressCoordinates } = routePositionAt(geometry, progress);
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => setProgress((value) => {
      if (value >= 1) { setPlaying(false); return 1; }
      return Math.min(1, value + 0.005);
    }), 70);
    return () => clearInterval(timer);
  }, [playing]);
  const shownFacilities = selectedRoute ? (selectedRoute.facilities || []) : facilities;
  const routeDistance = selectedRoute ? (Number(selectedRoute.distance_km) > 0 ? Number(selectedRoute.distance_km) : distanceOf(selectedRoute)).toFixed(2) : "—";
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><Badge><Compass size={12} /> JELAJAHI KOTA</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Rute lari pilihan</h2><p className="mt-1 text-sm text-[#859087]">Temukan jalur baru di sekitar Sungailiat.</p></div><div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9aa39a]" size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama rute" className="w-full rounded-xl border border-[#e4e9e1] bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#79a17b] sm:w-56" /></div></div>
    <div className="flex flex-wrap gap-2 rounded-2xl border border-[#e8ece5] bg-white p-3">
      <div className="flex items-center gap-2 pr-2 text-xs font-bold text-[#758177]"><Settings2 size={14} />Filter</div>
      <select value={difficulty} onChange={(event) => setDifficulty(event.target.value)} className="rounded-lg border border-[#e9ede7] bg-[#fbfcfa] px-3 py-2 text-xs font-semibold text-[#657268]"><option>Semua</option><option>Mudah</option><option>Sedang</option><option>Sulit</option></select>
      <select value={distance} onChange={(event) => setDistance(event.target.value)} className="rounded-lg border border-[#e9ede7] bg-[#fbfcfa] px-3 py-2 text-xs font-semibold text-[#657268]"><option>Semua</option><option>&lt; 3 km</option><option>3–5 km</option><option>&gt; 5 km</option></select>
      <span className="ml-auto self-center text-[11px] text-[#9aa29a]">{filtered.length} rute · {userPosition ? "terdekat dari lokasimu" : "lokasi belum aktif"}</span>
    </div>
    <div className="grid items-start gap-5 xl:grid-cols-[.8fr_1.5fr]">
      <div className="space-y-2">{loading ? <Panel><EmptyState icon={Route} title="Memuat rute" text="Sedang mengambil data rute joging." /></Panel> : visibleRoutes.map((route) => {
        const km = Number(route.distance_km) || distanceOf(route);
        const selected = Number(selectedRoute?.route_id) === Number(route.route_id);
        return <button key={route.route_id} onClick={async () => { if (selected) return; setProgress(0); setElevation([]); setPlaying(false); setElevation(await onSelect(route)); }} className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${selected ? "border-[#81a681] bg-[#f0f7ef]" : "border-[#e8ece5] bg-white hover:border-[#c5d8c3]"}`}><div className="flex items-center gap-2.5"><div className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${selected ? "bg-[#dcebd8] text-[#47774e]" : "bg-[#f3f5f1] text-[#839087]"}`}><Route size={15} /></div><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><h3 className="truncate text-xs font-bold text-[#3c4c40]">{route.route_name}</h3><ChevronRight size={14} className="shrink-0 text-[#a0a9a0]" /></div><div className="mt-1 flex items-center gap-1.5 text-[10px] text-[#89948a]"><span>{route.difficulty_level}</span><span>·</span><span>{km.toFixed(1)} km</span><span className="truncate">· {zoneName(zones, route.zone_id)}</span><span className="ml-auto shrink-0 text-[#4c7851]">{nearbyDistanceLabel(route.nearbyDistanceMeters)}</span></div></div></div></button>;
      })}{!loading && !filtered.length && <EmptyState icon={Route} title="Rute tidak ditemukan" text="Coba ubah filter atau kata pencarian." />}
        {!loading && <ListDisclosure open={showAllRoutes} onToggle={() => setShowAllRoutes((current) => !current)} total={nearbyRoutes.length} />}
        {locationError && <p className="px-2 text-[10px] leading-4 text-[#89948b]">{locationError}</p>}
      </div>
      <div className="space-y-4">
        <Panel className="overflow-hidden p-0"><div className="relative h-[280px] sm:h-[330px]"><MapCanvas routes={routes} facilities={selectedRoute ? shownFacilities : facilities} zones={zones} mode={mapMode} selectedRoute={selectedRoute} cursor={selectedRoute ? cursor : null} progressCoordinates={selectedRoute ? progressCoordinates : []} onSelectRoute={async (route) => { setProgress(0); setElevation([]); setPlaying(false); setElevation(await onSelect(route)); }} onSelectFacility={setSelectedFacility} /><MapModeSwitcher mode={mapMode} setMode={setMapMode} /><FacilityMarkerLegend /></div>
          <div className="p-4 sm:p-5">{selectedRoute ? <>
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-display text-base font-extrabold text-[#344438]">{selectedRoute.route_name}</h3><p className="mt-1 text-[10px] text-[#89948b]">Area · {zoneName(zones, selectedRoute.zone_id)}</p></div><Badge>{selectedRoute.difficulty_level}</Badge></div>
            <div className="mt-3 grid grid-cols-3 gap-2"><div className="rounded-lg bg-[#f5f8f3] p-2.5"><span className="text-[9px] font-bold text-[#8b968c]">JARAK</span><p className="mt-0.5 text-sm font-extrabold text-[#42684a]">{routeDistance} km</p></div><div className="rounded-lg bg-[#f5f8f3] p-2.5"><span className="text-[9px] font-bold text-[#8b968c]">ESTIMASI</span><p className="mt-0.5 text-sm font-extrabold text-[#42684a]">{Math.max(1, Math.round(Number(routeDistance) / 8 * 60))} mnt</p></div><div className="rounded-lg bg-[#f5f8f3] p-2.5"><span className="text-[9px] font-bold text-[#8b968c]">TITIK</span><p className="mt-0.5 text-sm font-extrabold text-[#42684a]">{shownFacilities.length}</p></div></div>
            <div className="mt-5 flex items-center gap-3"><Button variant="soft" onClick={() => { setPlaying(!playing); if (progress >= 1) setProgress(0); }}>{playing ? "Jeda jejak" : <><Navigation size={14} />Putar jejak</>}</Button><span className="text-xs text-[#849086]">{Math.round(progress * 100)}% lintasan</span><input aria-label="Progres lintasan" type="range" min="0" max="1" step="0.01" value={progress} onChange={(event) => { setPlaying(false); setProgress(Number(event.target.value)); }} className="min-w-20 flex-1 accent-[#4f8455]" /></div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-extrabold text-[#536156]">Profil elevasi</h4><span className="text-[10px] text-[#9aa39b]">{elevation.length ? "Perkiraan ketinggian (m)" : "Belum ada data elevasi untuk rute ini"}</span></div>
            {elevation.length ? <div className="mt-1 h-[130px]"><ChartWrap width="100%" height="100%"><LineChart data={elevation} margin={{ left: -25, right: 8, top: 8 }}><Grid vertical={false} stroke="#edf0eb" /><ChartXAxis dataKey="point" tick={{ fontSize: 9, fill: "#929c92" }} axisLine={false} tickLine={false} /><ChartYAxis tick={{ fontSize: 9, fill: "#929c92" }} axisLine={false} tickLine={false} /><ChartTooltip /><Line dataKey="elevation" type="monotone" stroke="#dd9a5c" strokeWidth={2} dot={false} /></LineChart></ChartWrap></div> : <div className="mt-2 flex items-center gap-2 rounded-xl bg-[#fbf8f1] px-3 py-2.5 text-[11px] text-[#938365]"><CircleHelp size={13} />Skema rute tidak menyimpan elevasi. Profil akan tampil setelah data elevasi tersedia.</div>}
            <div className="mt-4 border-t border-[#edf0eb] pt-3"><h4 className="text-[11px] font-extrabold text-[#536156]">Pos & fasilitas terdekat</h4><div className="mt-2 space-y-1.5">{shownFacilities.length ? shownFacilities.map((facility) => <button type="button" onClick={() => setSelectedFacility(facility)} key={facility.facility_id} className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#f7f9f5] px-2.5 py-2 text-left"><div className="flex min-w-0 items-center gap-2"><span className={`shrink-0 ${isAlongPoint(facility) ? "text-[#c87936]" : "text-[#54845b]"}`}>{isAlongPoint(facility) ? <Store size={13} /> : <Landmark size={13} />}</span><div className="min-w-0"><p className="truncate text-[10px] font-bold text-[#536156]">{facility.facility_name}{facility.sequence_order ? ` · #${facility.sequence_order}` : ""}</p><p className="truncate text-[9px] text-[#89948b]">{facilityCategoryLabel(facility.category)} · {facility.address || "Info belum tersedia"}</p></div></div><div className="shrink-0 text-right"><span className="text-[9px] font-semibold text-[#6e806f]">{Number(facility.is_operational) === 1 ? "Buka" : "Tutup"}</span>{Number.isFinite(Number(facility.distance_m)) && <p className="text-[9px] text-[#89948b]">{facility.distance_m} m</p>}</div></button>) : <EmptyState icon={Landmark} title="Belum ada pos di sekitar" text="Belum ada fasilitas yang terkait dengan rute ini." />}</div></div>
          </> : <div className="py-2"><h3 className="font-display text-base font-extrabold text-[#35463a]">Jelajahi peta rute</h3><p className="mt-1 text-xs text-[#89948b]">Pilih salah satu rute untuk melihat jarak, fasilitas, dan pemutar lintasan.</p><div className="mt-3 flex flex-wrap gap-2">{facilities.slice(0, 3).map((facility) => <Badge key={facility.facility_id} tone="gray"><MapPin size={10} />{facility.facility_name}</Badge>)}</div></div>}</div>
        </Panel>
        {selectedFacility && <Panel><div className="flex items-center justify-between"><h3 className="font-display font-extrabold text-[#36463a]">Informasi lokasi</h3><button type="button" onClick={() => setSelectedFacility(null)} className="rounded-lg p-1 text-[#89948b]" aria-label="Tutup informasi"><X size={15} /></button></div><FacilityInfoCard facility={selectedFacility} referenceCoordinates={selectedRoute?.route_path?.coordinates || [[106.11, -1.85]]} referenceLabel={selectedRoute ? "rute" : "pusat peta Sungailiat"} /></Panel>}
      </div>
    </div>
  </div>;
}

function zoneName(zones, zoneId) {
  return zones.find((zone) => Number(zone.zone_id) === Number(zoneId))?.zone_name || "Sungailiat";
}

function MapModeSwitcher({ mode, setMode }) {
  return <div className="absolute left-3 top-3 z-10 flex gap-1 rounded-xl border border-white/80 bg-white/95 p-1 shadow-lg backdrop-blur"><button onClick={() => setMode("standard")} className={`rounded-lg px-2.5 py-2 text-[10px] font-bold ${mode === "standard" ? "bg-[#eaf3e8] text-[#3e754b]" : "text-[#778279]"}`}>Standar</button><button onClick={() => setMode("satellite")} className={`rounded-lg px-2.5 py-2 text-[10px] font-bold ${mode === "satellite" ? "bg-[#eaf3e8] text-[#3e754b]" : "text-[#778279]"}`}>Satelit</button><button onClick={() => setMode("3d")} className={`rounded-lg px-2.5 py-2 text-[10px] font-bold ${mode === "3d" ? "bg-[#eaf3e8] text-[#3e754b]" : "text-[#778279]"}`}><Layers3 size={12} className="mr-1 inline" />3D</button></div>;
}

function FacilityMarkerLegend() {
  return <div className="absolute bottom-3 left-3 z-10 flex gap-3 rounded-lg border border-white/80 bg-white/95 px-3 py-2 text-[10px] font-semibold text-[#667369] shadow backdrop-blur"><span className="flex items-center gap-1.5 text-[#bd7337]"><Store size={13} />Pos AlongPoint</span><span className="flex items-center gap-1.5 text-[#54845b]"><Landmark size={13} />Fasilitas umum</span></div>;
}

function SpatialMapPicker({ kind, coordinates, onChange }) {
  const [mapMode, setMapMode] = useState("standard");
  const firstPoint = kind === "facility" ? coordinates.length === 2 ? coordinates : null : coordinates[0];
  const center = firstPoint || [106.11, -1.85];
  const geometry = kind === "route" && coordinates.length > 1
    ? { type: "LineString", coordinates }
    : kind === "zone" && coordinates.length >= 3
      ? { type: "Polygon", coordinates: [closePolygonRing(coordinates)] }
      : null;
  const handleMapClick = (event) => {
    const point = [Number(event.lngLat.lng.toFixed(7)), Number(event.lngLat.lat.toFixed(7))];
    onChange(kind === "facility" ? point : [...coordinates, point]);
  };
  return <div className="overflow-hidden rounded-xl border border-[#dfe7dc]">
    <div className="relative h-[280px]">
      <Map initialViewState={{ longitude: center[0], latitude: center[1], zoom: coordinates.length ? 15 : 12 }} mapStyle={mapMode === "satellite" ? satelliteStyle : standardStyle} style={{ width: "100%", height: "100%" }} onClick={handleMapClick} cursor="crosshair">
        <NavigationControl position="bottom-left" showCompass />
        {geometry && <Source id="spatial-draft" type="geojson" data={{ type: "Feature", properties: {}, geometry }}>
          {kind === "zone" && <Layer id="spatial-preview-fill" type="fill" paint={{ "fill-color": "#78a36f", "fill-opacity": .2 }} />}
          <Layer id="spatial-preview-line" type="line" paint={{ "line-color": kind === "zone" ? "#4f8053" : "#df8750", "line-width": 4 }} layout={{ "line-cap": "round", "line-join": "round" }} />
        </Source>}
        {kind === "facility" && coordinates.length === 2 && <Marker longitude={coordinates[0]} latitude={coordinates[1]}><div className="grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-[#d9754d] text-white shadow"><MapPin size={16} /></div></Marker>}
        {kind !== "facility" && coordinates.map((point, index) => <Marker key={`${point[0]}-${point[1]}-${index}`} longitude={point[0]} latitude={point[1]}><div className={`grid h-6 w-6 place-items-center rounded-full border-2 border-white text-[10px] font-extrabold text-white shadow ${index === 0 ? "bg-[#43814e]" : "bg-[#d9754d]"}`}>{index + 1}</div></Marker>)}
      </Map>
      <div className="absolute bottom-3 right-3 z-10 flex overflow-hidden rounded-xl border border-white/80 bg-white/95 p-1 shadow-lg backdrop-blur" role="group" aria-label="Tampilan peta">
        <button type="button" aria-pressed={mapMode === "standard"} onClick={() => setMapMode("standard")} className={`rounded-lg px-3 py-2 text-[11px] font-bold transition ${mapMode === "standard" ? "bg-[#eaf3e8] text-[#3e754b]" : "text-[#778279] hover:bg-[#f3f6f1]"}`}>Standar</button>
        <button type="button" aria-pressed={mapMode === "satellite"} onClick={() => setMapMode("satellite")} className={`rounded-lg px-3 py-2 text-[11px] font-bold transition ${mapMode === "satellite" ? "bg-[#eaf3e8] text-[#3e754b]" : "text-[#778279] hover:bg-[#f3f6f1]"}`}>Satelit</button>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f7f9f5] px-3 py-2">
      <p className="text-[10px] text-[#738075]">
        {kind === "facility" ? coordinates.length === 2 ? `Titik terpilih: ${coordinates[1]}, ${coordinates[0]}` : "Klik peta untuk menempatkan fasilitas" : `${coordinates.length} titik dipilih · klik peta untuk menambah titik`}
      </p>
      {kind !== "facility" && <div className="flex gap-2"><button type="button" onClick={() => onChange(coordinates.slice(0, -1))} disabled={!coordinates.length} className="rounded-lg border border-[#e0e7dc] bg-white px-2.5 py-1.5 text-[10px] font-bold text-[#667468] disabled:opacity-40">Undo titik</button><button type="button" onClick={() => onChange([])} disabled={!coordinates.length} className="rounded-lg border border-[#e0e7dc] bg-white px-2.5 py-1.5 text-[10px] font-bold text-[#667468] disabled:opacity-40">Reset</button></div>}
      {kind === "facility" && coordinates.length === 2 && <button type="button" onClick={() => onChange([])} className="rounded-lg border border-[#e0e7dc] bg-white px-2.5 py-1.5 text-[10px] font-bold text-[#667468]">Reset titik</button>}
    </div>
  </div>;
}

function nearestReferencePoint(destination, referenceCoordinates) {
  if (!Array.isArray(destination)) return null;
  const points = Array.isArray(referenceCoordinates?.[0]) ? referenceCoordinates : [referenceCoordinates];
  return points.filter((point) => Array.isArray(point) && point.length >= 2)
    .map((point) => ({ point, distance: pointDistanceAndDirection(point, destination) }))
    .filter((entry) => entry.distance)
    .sort((first, second) => first.distance.distanceMeters - second.distance.distanceMeters)[0]?.point || null;
}

function zoneCenterCoordinates(zone) {
  const ring = zone?.boundary?.coordinates?.[0] || [];
  const points = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  if (!points.length) return null;
  return points.reduce((center, point) => [center[0] + point[0] / points.length, center[1] + point[1] / points.length], [0, 0]);
}

function FacilityInfoCard({ facility, referenceCoordinates, referenceLabel }) {
  if (!facility) return null;
  const coordinates = facility.location?.coordinates;
  const origin = nearestReferencePoint(coordinates, referenceCoordinates);
  const distance = pointDistanceAndDirection(origin, coordinates);
  return <div className="mt-3 rounded-xl border border-[#e6ebe3] bg-white p-3" aria-live="polite">
    <div className="flex items-start gap-2"><div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${isAlongPoint(facility) ? "bg-[#fff1df] text-[#c87936]" : "bg-[#edf5eb] text-[#54845b]"}`}>{isAlongPoint(facility) ? <Store size={16} /> : <Landmark size={16} />}</div><div className="min-w-0"><p className="text-xs font-extrabold text-[#425246]">{facility.facility_name}</p><p className="mt-1 text-[10px] font-semibold text-[#718075]">{facilityCategoryLabel(facility.category)} · {Number(facility.is_operational) === 1 ? "Beroperasi" : "Tidak beroperasi"}</p></div></div>
    <p className="mt-2 text-[10px] leading-4 text-[#89948b]">{facility.description || facility.address || "Informasi fasilitas belum tersedia."}</p>
    <p className="mt-2 text-[10px] font-semibold text-[#66786a]">{distance ? `${distance.distanceMeters} m ${distance.direction} dari ${referenceLabel}` : "Jarak dan arah belum tersedia"}</p>
  </div>;
}

function MapCanvas({ routes, facilities, zones, mode, selectedRoute, selectedZone, onSelectRoute, onSelectZone, onSelectFacility, focusTarget, cursor, progressCoordinates = [], userLocation }) {
  const mapRef = useRef(null);
  const coordinates = selectedRoute?.route_path?.coordinates || [];
  const center = coordinates[0] || selectedZone?.boundary?.coordinates?.[0]?.[0] || [106.11, -1.85];
  const routeFeatures = useMemo(() => routes.filter((route) => route.route_path).map((route) => ({ type: "Feature", properties: { id: route.route_id }, geometry: route.route_path })), [routes]);
  const boundaryFeatures = useMemo(() => zones.filter((zone) => zone.boundary).map((zone) => ({ type: "Feature", properties: { id: zone.zone_id, selected: Number(zone.zone_id) === Number(selectedZone?.zone_id) }, geometry: zone.boundary })), [zones, selectedZone?.zone_id]);
  const selectedFeature = selectedRoute?.route_path ? { type: "Feature", properties: {}, geometry: selectedRoute.route_path } : null;
  const progressFeature = progressCoordinates.length > 1
    ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: progressCoordinates } }
    : { type: "FeatureCollection", features: [] };
  const interactiveLayers = [
    ...(boundaryFeatures.length ? ["zone-fill", "zone-stroke"] : []),
    ...(routeFeatures.length ? ["route-line"] : []),
  ];
  useEffect(() => {
    const points = focusTarget?.coordinates || [];
    if (!points.length || !mapRef.current) return;
    if (points.length > 1) {
      const bounds = points.reduce((value, point) => value.extend(point), new LngLatBounds(points[0], points[0]));
      mapRef.current.fitBounds(bounds, { padding: 60, duration: 650, maxZoom: 15, pitch: mode === "3d" ? 65 : 0, bearing: mode === "3d" ? 32 : 0 });
    } else {
      mapRef.current.flyTo({ center: points[0], zoom: mode === "3d" ? 16 : 15, duration: 650, pitch: mode === "3d" ? 65 : 0, bearing: mode === "3d" ? 32 : 0 });
    }
  }, [focusTarget, mode]);
  useEffect(() => {
    const points = selectedRoute?.route_path?.coordinates || [];
    if (!points.length || !mapRef.current) return;
    if (points.length > 1) {
      const bounds = points.reduce((value, point) => value.extend(point), new LngLatBounds(points[0], points[0]));
      mapRef.current.fitBounds(bounds, { padding: 55, duration: 450, maxZoom: 15 });
    } else {
      mapRef.current.flyTo({ center: points[0], zoom: 15, duration: 450 });
    }
  }, [selectedRoute?.route_id]);
  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.easeTo({ pitch: mode === "3d" ? 65 : 0, bearing: mode === "3d" ? 32 : 0, duration: 300 });
  }, [mode]);
  return <Map ref={mapRef} initialViewState={{ longitude: center[0], latitude: center[1], zoom: mode === "3d" ? 15 : 13, pitch: mode === "3d" ? 65 : 0, bearing: mode === "3d" ? 32 : 0 }} mapStyle={mode === "satellite" ? satelliteStyle : mode === "3d" ? threeDStyle : standardStyle} maxPitch={85} dragRotate style={{ width: "100%", height: "100%" }} terrain={mode === "3d" ? { source: "terrain", exaggeration: 1.6 } : undefined} interactiveLayerIds={interactiveLayers} onClick={(event) => {
    const feature = event.features?.[0];
    if (!feature) return;
    if (feature.layer.id === "route-line") {
      const route = routes.find((candidate) => Number(candidate.route_id) === Number(feature.properties?.id));
      if (route) onSelectRoute?.(route);
      return;
    }
    const zone = zones.find((candidate) => Number(candidate.zone_id) === Number(feature.properties?.id));
    if (zone) onSelectZone?.(zone);
  }} onLoad={(event) => {
    const points = focusTarget?.coordinates || selectedRoute?.route_path?.coordinates || selectedZone?.boundary?.coordinates?.[0] || [];
    if (points.length > 1) {
      const bounds = points.reduce((value, point) => value.extend(point), new LngLatBounds(points[0], points[0]));
      event.target.fitBounds(bounds, { padding: 55, duration: 400, maxZoom: 15, pitch: mode === "3d" ? 65 : 0, bearing: mode === "3d" ? 32 : 0 });
    } else if (points.length === 1) {
      event.target.flyTo({ center: points[0], zoom: mode === "3d" ? 16 : 15, duration: 400, pitch: mode === "3d" ? 65 : 0, bearing: mode === "3d" ? 32 : 0 });
    }
  }}>
    {mode === "3d" && <Source id="terrain" type="raster-dem" url="https://demotiles.maplibre.org/terrain-tiles/tiles.json" tileSize={256} />}
    <NavigationControl position="bottom-right" showCompass />
    {boundaryFeatures.length > 0 && <Source id="zones" type="geojson" data={{ type: "FeatureCollection", features: boundaryFeatures }}><Layer id="zone-fill" type="fill" paint={{ "fill-color": ["case", ["get", "selected"], "#e6a14c", "#87aa77"], "fill-opacity": .18 }} /><Layer id="zone-stroke" type="line" paint={{ "line-color": "#668d64", "line-width": 2, "line-dasharray": [3, 2] }} /></Source>}
    {routeFeatures.length > 0 && <Source id="routes" type="geojson" data={{ type: "FeatureCollection", features: routeFeatures }}><Layer id="route-line" type="line" paint={{ "line-color": "#4b8154", "line-width": 3, "line-opacity": .65, "line-dasharray": [1.5, 1.2] }} layout={{ "line-cap": "round", "line-join": "round" }} /></Source>}
    {selectedFeature && <Source id="selected-route-highlight" type="geojson" data={selectedFeature}><Layer id="selected-route-highlight-line" type="line" paint={{ "line-color": "#e38c55", "line-width": 5, "line-opacity": .95 }} layout={{ "line-cap": "round", "line-join": "round" }} /></Source>}
    {selectedFeature && <Source id="selected-route-progress" type="geojson" data={progressFeature}><Layer id="selected-route-progress-line" type="line" paint={{ "line-color": "#4f8d59", "line-width": 6 }} layout={{ "line-cap": "round", "line-join": "round" }} /></Source>}
    {facilities.map((facility) => {
      const point = facility.location?.coordinates;
      const AlongPointIcon = isAlongPoint(facility) ? Store : Landmark;
      return point ? <Marker key={facility.facility_id} longitude={point[0]} latitude={point[1]} anchor="bottom"><button type="button" onClick={(event) => { event.stopPropagation(); onSelectFacility?.(facility); }} aria-label={`Info ${facility.facility_name}`} title={`${facility.facility_name} · ${facilityCategoryLabel(facility.category)}`} className={`grid h-9 w-9 place-items-center rounded-xl border-2 border-white shadow-md ${isAlongPoint(facility) ? "bg-[#fff1df] text-[#c87936]" : "bg-white text-[#4b7e53]"}`}><AlongPointIcon size={16} /></button></Marker> : null;
    })}
    {userLocation && <Marker longitude={userLocation[0]} latitude={userLocation[1]}><div className="h-4 w-4 rounded-full border-[3px] border-white bg-[#4788e8] shadow-[0_0_0_6px_#4788e840]" title="Posisi kamu" /></Marker>}
    {selectedRoute?.route_path?.coordinates?.[0] && <Marker longitude={selectedRoute.route_path.coordinates[0][0]} latitude={selectedRoute.route_path.coordinates[0][1]} anchor="bottom"><div className="rounded-full border-2 border-white bg-[#43814e] px-2 py-1 text-[9px] font-extrabold text-white shadow">MULAI</div></Marker>}
    {selectedRoute?.route_path?.coordinates?.length > 1 && <Marker longitude={selectedRoute.route_path.coordinates[selectedRoute.route_path.coordinates.length - 1][0]} latitude={selectedRoute.route_path.coordinates[selectedRoute.route_path.coordinates.length - 1][1]} anchor="bottom"><div className="rounded-full border-2 border-white bg-[#c9664f] px-2 py-1 text-[9px] font-extrabold text-white shadow">AKHIR</div></Marker>}
    {selectedRoute?.facilities?.filter((facility) => facility.sequence_order).map((facility) => {
      const point = facility.location?.coordinates;
      return point ? <Marker key={`checkpoint-${facility.facility_id}`} longitude={point[0]} latitude={point[1]} anchor="bottom"><button type="button" onClick={(event) => { event.stopPropagation(); onSelectFacility?.(facility); }} aria-label={`Info ${facility.facility_name}`} title={`${facility.facility_name} · ${facilityCategoryLabel(facility.category)}`} className={`grid h-8 w-8 place-items-center rounded-full border-2 border-white text-[10px] font-extrabold text-white shadow ${isAlongPoint(facility) ? "bg-[#d98742]" : "bg-[#4b7e53]"}`}>{facility.sequence_order}</button></Marker> : null;
    })}
    {cursor && <Marker longitude={cursor[0]} latitude={cursor[1]}><div className="h-4 w-4 rounded-full border-[3px] border-white bg-[#4f8d59] shadow-lg" /></Marker>}
  </Map>;
}

function MapPage({ routes, facilities, zones, selectedRoute, selectedZone, loading, onSelectRoute, onSelectZone }) {
  const [mode, setMode] = useState("standard");
  const [category, setCategory] = useState("Semua");
  const [query, setQuery] = useState("");
  const [focusTarget, setFocusTarget] = useState(null);
  const [selectedFacility, setSelectedFacility] = useState(null);
  const [showAllFacilities, setShowAllFacilities] = useState(false);
  const [showAllZones, setShowAllZones] = useState(false);
  const [showAllRoutes, setShowAllRoutes] = useState(false);
  const { position: userPosition, locationError } = useLivePosition();
  const zoneFacilities = useMemo(() => selectedZone ? facilities.filter((facility) => Number(facility.zone_id) === Number(selectedZone.zone_id)) : facilities, [facilities, selectedZone?.zone_id]);
  const selectedFacilities = selectedRoute?.facilities || zoneFacilities;
  const filtered = useMemo(() => selectedFacilities.filter((facility) => (category === "Semua" || facility.category === category) && facility.facility_name.toLowerCase().includes(query.toLowerCase())), [selectedFacilities, category, query]);
  const filteredZones = useMemo(() => zones.filter((zone) => zone.zone_name.toLowerCase().includes(query.toLowerCase())), [zones, query]);
  const filteredRoutes = useMemo(() => routes.filter((route) => route.route_name.toLowerCase().includes(query.toLowerCase())), [routes, query]);
  const nearbyFacilities = useMemo(() => sortNearby(filtered, userPosition, (facility) => facility.location?.coordinates), [filtered, userPosition]);
  const nearbyZones = useMemo(() => sortNearby(filteredZones, userPosition, (zone) => {
    const center = zoneCenterCoordinates(zone);
    return center ? [center] : [];
  }), [filteredZones, userPosition]);
  const nearbyRoutes = useMemo(() => sortNearby(filteredRoutes, userPosition, (route) => route.route_path?.coordinates || []), [filteredRoutes, userPosition]);
  const visibleFacilities = showAllFacilities ? nearbyFacilities : nearbyFacilities.slice(0, 2);
  const visibleZones = showAllZones ? nearbyZones : nearbyZones.slice(0, 2);
  const visibleRoutes = showAllRoutes ? nearbyRoutes : nearbyRoutes.slice(0, 2);
  const categories = useMemo(() => ["Semua", ...new Set(facilities.map((facility) => facility.category))], [facilities]);
  const referenceCoordinates = selectedRoute?.route_path?.coordinates || (selectedZone ? zoneCenterCoordinates(selectedZone) : null) || [[106.11, -1.85]];
  const referenceLabel = selectedRoute ? "rute" : selectedZone ? `pusat zona ${selectedZone.zone_name}` : "pusat peta Sungailiat";
  const focusPoint = (coordinates) => setFocusTarget({ coordinates, updatedAt: Date.now() });
  const selectRoute = async (route) => {
    const details = await onSelectRoute(route);
    if (details) focusPoint(details.route_path?.coordinates || []);
  };
  const selectZone = (zone) => {
    onSelectZone(zone);
    focusPoint(zone?.boundary?.coordinates?.[0] || []);
  };
  return <div className="space-y-5"><div className="flex flex-wrap items-end justify-between gap-3"><div><Badge><MapPin size={12} /> SUNGAILIAT</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Zona, Pos & fasilitas</h2><p className="mt-1 text-sm text-[#859087]">Pos AlongPoint ditandai terpisah dari fasilitas umum di peta.</p>{locationError && <p className="mt-1 text-[10px] text-[#89948b]">{locationError}</p>}</div><label className="relative block w-full sm:w-72"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9aa39a]" size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari rute, zona, atau fasilitas" className="w-full rounded-xl border border-[#e4e9e1] bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#79a17b]" /></label></div>
    <div className="grid gap-5 xl:grid-cols-[1fr_310px]"><Panel className="relative overflow-hidden p-0"><div className="h-[min(68vh,670px)] min-h-[420px]"><MapCanvas routes={routes} facilities={filtered} zones={zones} mode={mode} selectedRoute={selectedRoute} selectedZone={selectedZone} onSelectRoute={selectRoute} onSelectZone={selectZone} onSelectFacility={setSelectedFacility} focusTarget={focusTarget} userLocation={userPosition} /></div><MapModeSwitcher mode={mode} setMode={setMode} /><FacilityMarkerLegend /></Panel>
      <div className="space-y-4">
        <Panel className="p-4">
          <div className="flex items-center justify-between"><div><h3 className="font-display text-sm font-extrabold text-[#36463a]">{selectedRoute ? "Fasilitas sepanjang rute" : selectedZone ? `Fasilitas · ${selectedZone.zone_name}` : "Fasilitas sekitar"}</h3><p className="mt-1 text-[10px] text-[#8b958c]">{filtered.length} titik · {userPosition ? "terdekat dari lokasimu" : "lokasi belum aktif"}</p></div><div className="grid h-8 w-8 place-items-center rounded-lg bg-[#edf5eb] text-[#54845b]"><Landmark size={15} /></div></div>
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="mt-3 w-full rounded-lg border border-[#e7ebe5] bg-white px-3 py-2 text-[11px] text-[#667369]">{categories.map((item) => <option value={item} key={item}>{item === "Semua" ? item : facilityCategoryLabel(item)}</option>)}</select>
          <div className="mt-2 max-h-[340px] space-y-1.5 overflow-auto">{loading ? <EmptyState title="Memuat fasilitas" text="Sedang mengambil data fasilitas peta." /> : visibleFacilities.length ? visibleFacilities.map((facility) => <NearbyRow key={facility.facility_id} icon={isAlongPoint(facility) ? Store : Landmark} title={facility.facility_name} subtitle={`${facilityCategoryLabel(facility.category)} · ${Number(facility.is_operational) === 1 ? "Buka" : "Tutup"} · ${facility.address || "Info belum tersedia"}`} distance={nearbyDistanceLabel(facility.nearbyDistanceMeters)} onSelect={() => setSelectedFacility(facility)} onFocus={() => focusPoint(facility.location?.coordinates || [])} />) : <EmptyState icon={Landmark} title="Belum ada fasilitas" text="Tidak ada fasilitas yang cocok. Coba kata kunci atau kategori lain." />}</div>
          {!loading && <ListDisclosure open={showAllFacilities} onToggle={() => setShowAllFacilities((current) => !current)} total={nearbyFacilities.length} />}
          {selectedFacility && <><div className="mt-3 flex items-center justify-between border-t border-[#edf0eb] pt-2"><span className="text-[9px] font-bold uppercase tracking-wide text-[#88938a]">Detail lokasi</span><button type="button" onClick={() => setSelectedFacility(null)} className="text-[#89948b]" aria-label="Tutup informasi"><X size={13} /></button></div><FacilityInfoCard facility={selectedFacility} referenceCoordinates={referenceCoordinates} referenceLabel={referenceLabel} /></>}
        </Panel>
        <Panel className="p-4"><div className="flex items-center justify-between"><h3 className="font-display text-sm font-extrabold text-[#36463a]">Zona olahraga</h3>{selectedZone && <button className="text-[10px] font-bold text-[#4a7b50]" onClick={() => selectZone(null)}>Reset</button>}</div><div className="mt-2 space-y-1.5">{loading ? <p className="text-xs text-[#89948b]">Memuat zona...</p> : visibleZones.length ? visibleZones.map((zone) => <NearbyRow key={zone.zone_id} icon={Landmark} title={zone.zone_name} subtitle="Zona olahraga Sungailiat" distance={nearbyDistanceLabel(zone.nearbyDistanceMeters)} selected={Number(selectedZone?.zone_id) === Number(zone.zone_id)} onSelect={() => selectZone(zone)} onFocus={() => { selectZone(zone); focusPoint(zone.boundary?.coordinates?.[0] || []); }} />) : <EmptyState title="Belum ada zona" text="Zona olahraga yang tersedia akan muncul di sini." />}</div><ListDisclosure open={showAllZones} onToggle={() => setShowAllZones((current) => !current)} total={nearbyZones.length} /></Panel>
        <Panel className="p-4"><h3 className="font-display text-sm font-extrabold text-[#36463a]">Jalur joging</h3><div className="mt-2 space-y-1.5">{loading ? <p className="text-xs text-[#89948b]">Memuat rute...</p> : visibleRoutes.length ? visibleRoutes.map((route) => <NearbyRow key={route.route_id} icon={Route} title={route.route_name} subtitle={`${route.difficulty_level} · ${(Number(route.distance_km) || distanceOf(route)).toFixed(1)} km`} distance={nearbyDistanceLabel(route.nearbyDistanceMeters)} selected={Number(selectedRoute?.route_id) === Number(route.route_id)} onSelect={() => selectRoute(route)} onFocus={() => selectRoute(route)} />) : <EmptyState icon={Route} title="Belum ada rute" text="Rute joging yang tersedia akan muncul di sini." />}</div><ListDisclosure open={showAllRoutes} onToggle={() => setShowAllRoutes((current) => !current)} total={nearbyRoutes.length} /></Panel>
      </div>
    </div>
  </div>;
}

function CommunityPage({ posts, loading, onLike, onPost }) {
  const [open, setOpen] = useState(false);
  const [caption, setCaption] = useState("");
  const [photo, setPhoto] = useState(null);
  const [distance, setDistance] = useState("");
  const [duration, setDuration] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    if (!photo) return;
    const formData = new FormData();
    formData.append("photo", photo);
    formData.append("caption", caption);
    formData.append("distanceKm", distance);
    formData.append("durationMinutes", duration);
    await onPost(formData);
    setOpen(false); setCaption(""); setPhoto(null); setDistance(""); setDuration("");
  };
  return <div className="mx-auto max-w-[1000px] space-y-5"><div className="flex flex-wrap items-end justify-between gap-3"><div><Badge><Users size={12} /> ALBUM KITE</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Album Kite</h2><p className="mt-1 text-sm text-[#859087]">Simpan dan rayakan momen gerak warga Sungailiat.</p></div><Button onClick={() => setOpen(!open)}><Plus size={16} />Tambah foto</Button></div>
    {open && <Panel><div className="flex items-start justify-between"><div><h3 className="font-display font-extrabold text-[#344438]">Tambah momen ke Album Kite</h3><p className="mt-1 text-xs text-[#89948b]">Bagikan foto, jarak, dan waktumu.</p></div><button onClick={() => setOpen(false)} className="p-1 text-[#8b968d]"><X size={17} /></button></div><form onSubmit={submit} className="mt-4 grid gap-3 md:grid-cols-2"><label className="flex min-h-[125px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#cbd8c8] bg-[#f7faf5] text-center"><ImagePlus size={22} className="text-[#668d67]" /><span className="mt-2 text-xs font-bold text-[#617461]">{photo?.name || "Pilih foto · JPG, PNG, WebP · maks 5 MB"}</span><input type="file" className="hidden" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0] || null)} /></label><div className="space-y-3"><textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={2000} placeholder="Tulis caption..." rows={3} className="w-full resize-none rounded-xl border border-[#e4e9e1] px-3 py-3 text-sm outline-none focus:border-[#78a27a]" /><div className="grid grid-cols-2 gap-2"><Field label="Jarak (km)" type="number" step="0.1" min="0" placeholder="5.0" value={distance} onChange={(event) => setDistance(event.target.value)} /><Field label="Durasi (menit)" type="number" min="0" placeholder="35" value={duration} onChange={(event) => setDuration(event.target.value)} /></div></div><div className="flex justify-end md:col-span-2"><Button type="submit" disabled={!photo}><ImagePlus size={15} />Bagikan ke Album Kite</Button></div></form></Panel>}
    {loading ? <Panel><EmptyState icon={Users} title="Memuat Album Kite" text="Sedang mengambil foto dan aktivitas terbaru." /></Panel> : posts.length ? <div className="grid gap-4 md:grid-cols-2">{posts.map((post) => <Panel key={post.post_id} className="overflow-hidden p-0"><div className="flex items-center gap-3 p-4"><Avatar name={post.full_name} photoUrl={post.profile_photo_url} small /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><p className="text-sm font-bold text-[#3c4b3f]">{post.full_name}</p>{post.vip_badge_active && <Badge tone="gold"><Crown size={10} />VIP</Badge>}</div><p className="mt-0.5 text-[10px] text-[#96a097]">{post.profile_title || "Pelari Sungailiat"} · {new Date(post.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}</p></div></div><img src={post.photo_url} alt="Foto kegiatan" className="max-h-[310px] w-full bg-[#f0f3ee] object-cover" loading="lazy" /><div className="p-4"><p className="text-sm leading-6 text-[#5d6a60]">{post.caption || "Bergerak bersama hari ini."}</p><div className="mt-3 flex flex-wrap gap-2">{post.distance_km && <Badge tone="gray"><Route size={10} />{Number(post.distance_km).toFixed(1)} km</Badge>}{post.duration_minutes && <Badge tone="gray"><Clock3 size={10} />{post.duration_minutes} menit</Badge>}{post.avg_pace && <Badge tone="gray"><Timer size={10} />{post.avg_pace} /km</Badge>}</div><button onClick={() => onLike(post.post_id)} className={`mt-4 inline-flex items-center gap-1.5 text-xs font-bold ${post.liked ? "text-[#d36b60]" : "text-[#879188] hover:text-[#d36b60]"}`}><Heart size={16} fill={post.liked ? "currentColor" : "none"} />{post.like_count} suka</button></div></Panel>)}</div> : <Panel><EmptyState icon={Users} title="Album Kite masih kosong" text="Bagikan foto momen lari dan ajak warga bergerak." action={<Button variant="soft" onClick={() => setOpen(true)}><Plus size={14} />Tambah foto</Button>} /></Panel>}
  </div>;
}

function ActivityPage({ data, premium, user, routes, onStartQuest, onCancelQuest, onQuest, onRefresh, loading, trackerStatus, trackerSaving, trackerMode, setTrackerMode, trackerMetrics, onStartRun, onPauseRun, onResumeRun, onStopRun }) {
  return <div className="space-y-5"><div><Badge><TrendingUp size={12} /> PROGRES PRIBADI</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Aktivitas & progresmu</h2><p className="mt-1 text-sm text-[#859087]">Riwayat, catatan pace, quest, dan saldo poin terkumpul.</p></div>
    <ActivityTracker premium={premium} mode={trackerMode} setMode={setTrackerMode} status={trackerStatus} saving={trackerSaving} metrics={trackerMetrics} onStart={onStartRun} onPause={onPauseRun} onResume={onResumeRun} onFinish={onStopRun} />
    <div className="grid gap-5 xl:grid-cols-[1.25fr_.85fr]"><Panel><div className="flex items-start justify-between"><div><h3 className="font-display font-extrabold text-[#38493c]">Grafik pace</h3><p className="mt-1 text-xs text-[#89948b]">Rata-rata menit per kilometer · sesi jogging/jalan kaki</p></div><Badge>{data.activities.filter((item) => item.activityMode !== "cycling").length} sesi</Badge></div>
        {loading ? <EmptyState icon={TrendingUp} title="Memuat grafik pace" text="Sedang mengambil riwayat sesi lari." /> : data.activities.some((activity) => activity.avgPace && activity.activityMode !== "cycling") ? <div className="mt-4 h-[225px]"><ResponsiveContainer width="100%" height="100%"><LineChart data={[...data.activities].filter((activity) => activity.activityMode !== "cycling").reverse().map((activity, index) => ({ session: `#${index + 1}`, pace: Number(String(activity.avgPace || "0").split(":")[0]) + Number(String(activity.avgPace || "0").split(":")[1] || 0) / 60 }))} margin={{ left: -20, right: 10 }}><CartesianGrid stroke="#edf0eb" strokeDasharray="4 5" vertical={false} /><XAxis dataKey="session" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#8d988e" }} /><YAxis reversed axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#8d988e" }} /><Tooltip formatter={(value) => [`${Math.floor(value)}:${String(Math.round((value % 1) * 60)).padStart(2, "0")} /km`, "Pace"]} /><Line type="monotone" dataKey="pace" stroke="#d88d58" strokeWidth={2.5} dot={{ r: 3, fill: "#d88d58" }} /></LineChart></ResponsiveContainer></div> : <EmptyState icon={TrendingUp} title="Grafik pace menunggumu" text="Catat aktivitas untuk melihat perubahan kecepatan larimu." />}
      </Panel>
    </div>
    <div className="grid gap-5 xl:grid-cols-[1.25fr_.85fr]">    <Panel><div className="flex items-center justify-between"><div><h3 className="font-display font-extrabold text-[#38493c]">Riwayat aktivitas</h3><p className="mt-1 text-xs text-[#89948b]">Sesi terbaru</p></div><Badge tone="gray"><CalendarDays size={11} />30 terakhir</Badge></div>{loading ? <EmptyState icon={Route} title="Memuat riwayat" text="Sedang mengambil aktivitas terbaru." /> : data.activities.length ? <div className="mt-3 divide-y divide-[#eff1ed]">{data.activities.map((item) => <ActivityRow key={item.activity_id} item={item} route={routes.find((route) => Number(route.route_id) === Number(item.route_id))} />)}</div> : <EmptyState icon={Route} title="Belum ada riwayat" text="Mulai dengan mencatat aktivitas pertamamu." />}</Panel>
      <div className="space-y-5"><Panel><div className="flex items-center justify-between"><div><h3 className="font-display font-extrabold text-[#38493c]">Quest & poin</h3><p className="mt-1 text-xs text-[#89948b]">Poin digunakan di pos, tidak dapat dicairkan.</p></div><Badge tone="gold"><Zap size={11} />{Number(user.point_balance || 0)} poin</Badge></div><div className="mt-4 space-y-2">{loading ? <EmptyState icon={Trophy} title="Memuat quest" text="Sedang mengambil status dan progres quest." /> : data.quests.length ? data.quests.map((quest) => {
        const progress = Number(quest.progress_km || 0);
        const target = Number(quest.target_distance_km);
        const canClaim = quest.started && progress >= target;
        return <div key={quest.quest_id} className="flex items-center gap-2.5 rounded-xl border border-[#edf0eb] p-3"><div className="grid h-8 w-8 place-items-center rounded-lg bg-[#fff4dc] text-[#b88024]"><Trophy size={15} /></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#455348]">{quest.quest_title}</p><p className="mt-1 text-[10px] text-[#8b968d]">{progress.toFixed(2)} / {target} km · {quest.reward_points} poin</p></div>{quest.completed ? <Badge><Check size={10} />Selesai</Badge> : <div className="flex shrink-0 items-center gap-1.5">{canClaim && <button onClick={() => onQuest(quest)} className="rounded-lg bg-[#eaf3e8] px-2 py-1.5 text-[10px] font-bold text-[#47774e]">Klaim</button>}{quest.started ? <button onClick={() => onCancelQuest(quest)} className="rounded-lg px-2 py-1.5 text-[10px] font-bold text-[#bd5749] hover:bg-[#fff0ed]">Batalkan</button> : <button onClick={() => onStartQuest(quest)} className="rounded-lg bg-[#eaf3e8] px-2 py-1.5 text-[10px] font-bold text-[#47774e]">Mulai Quest</button>}</div>}</div>;
      }) : <EmptyState icon={Trophy} title="Quest belum tersedia" text="Quest baru akan tampil di sini setelah tersedia." />}</div></Panel>
        <Panel className="bg-[#f1f6ef]"><div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#56855b]"><Crown size={18} /></div><div><h3 className="font-display text-sm font-extrabold text-[#3c543f]">Status keanggotaan</h3><p className="mt-1 text-[11px] text-[#738274]">{data.membership ? `${data.membership.plan_name} · ${data.membership.status}` : "Akun gratis · fitur dasar lengkap"}</p></div></div><div className="mt-3 flex gap-2"><Badge tone={premium ? "gold" : "gray"}><BadgeCheck size={11} />{premium ? "VIP aktif" : "Warga"}</Badge>{data.membership && <Badge tone="green"><Bookmark size={10} />Kuota simpan {data.membership.remaining_storage_quota}</Badge>}</div><button onClick={onRefresh} className="mt-4 text-xs font-bold text-[#4d7b52]">Perbarui status <ArrowRight size={12} className="ml-1 inline" /></button></Panel></div>
    </div>
  </div>;
}

function BookingOrderModal({ initialItem, items, facilities, membership, pointBalance, onClose, onConfirm, busy }) {
  const [facilityId, setFacilityId] = useState(String(initialItem.facility_id));
  const [itemId, setItemId] = useState(String(initialItem.pos_item_id));
  const [quantity, setQuantity] = useState(1);
  const [usePoints, setUsePoints] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("qris");
  const categoryItems = items.filter((item) => ["storage", "equipment"].includes(item.item_type));
  const availableFacilities = facilities.filter(isAlongPoint);
  const facilityItems = categoryItems.filter((item) => String(item.facility_id) === facilityId);
  const selectedItem = facilityItems.find((item) => String(item.pos_item_id) === itemId) || facilityItems[0] || null;
  useEffect(() => {
    if (!availableFacilities.some((facility) => String(facility.facility_id) === facilityId)) {
      setFacilityId(String(availableFacilities[0]?.facility_id || ""));
    }
    if (!facilityItems.some((item) => String(item.pos_item_id) === itemId)) {
      setItemId(String(facilityItems[0]?.pos_item_id || ""));
      setQuantity(1);
    }
  }, [facilityId, facilityItems, availableFacilities, itemId]);
  const maxQuantity = selectedItem
    ? selectedItem.item_type === "storage" ? 100 : Math.min(100, Number(selectedItem.stock_qty))
    : 0;
  const qty = Math.min(Math.max(1, Math.floor(Number(quantity) || 1)), Math.max(1, maxQuantity));
  const canRedeemPoints = Number(selectedItem?.allow_point_redeem) === 1;
  const isStorage = selectedItem?.item_type === "storage";
  const vipActive = Boolean(membership);
  const remainingStorageQuota = Math.max(0, Number(membership?.remaining_storage_quota || 0));
  const quotaUnits = isStorage && vipActive ? Math.min(qty, remainingStorageQuota) : 0;
  const unitPrice = isStorage ? STORAGE_NORMAL_RATE : Number(selectedItem?.price_idr || 0);
  let originalPriceTotal = 0;
  let automaticDiscount = 0;
  let payableBeforePoints = 0;
  for (let index = 0; index < qty; index += 1) {
    const usesQuota = index < quotaUnits;
    const discount = usesQuota
      ? 0
      : isStorage && vipActive
        ? STORAGE_NORMAL_RATE - STORAGE_MEMBER_RATE
        : selectedItem?.item_type === "equipment" && membership
          ? Math.floor(unitPrice * Number(membership.discount_pct_snapshot) / 100)
          : 0;
    originalPriceTotal += unitPrice;
    automaticDiscount += usesQuota ? unitPrice : discount;
    payableBeforePoints += usesQuota ? 0 : Math.max(0, unitPrice - discount);
  }
  const pointsUsed = usePoints && canRedeemPoints
    ? Math.min(Number(pointBalance), payableBeforePoints)
    : 0;
  const finalCash = Math.max(0, payableBeforePoints - pointsUsed);
  const storageTariffLabel = isStorage
    ? qty === 1
      ? vipActive
        ? remainingStorageQuota > 0
          ? `Gratis (Kuota VIP tersisa ${remainingStorageQuota} dari ${VIP_FREE_STORAGE_QUOTA})`
          : "Tarif Member VIP (Kuota gratis 6x habis)"
        : "Tarif Penitipan Normal"
      : quotaUnits === qty
        ? `${qty}x gratis (Kuota VIP tersisa ${remainingStorageQuota} dari ${VIP_FREE_STORAGE_QUOTA})`
        : quotaUnits > 0
          ? `${quotaUnits}x gratis · ${qty - quotaUnits}x Tarif Member VIP Rp2.000`
          : vipActive
            ? `${qty}x Tarif Member VIP (Kuota gratis 6x habis)`
            : `${qty}x Tarif Penitipan Normal`
    : "";
  return <Modal title="Konfirmasi booking pos" onClose={() => { if (!busy) onClose(); }}>
    <div className="space-y-3">
      <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Pos AlongPoint</span><select value={facilityId} onChange={(event) => setFacilityId(event.target.value)} disabled={!availableFacilities.length} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm">{availableFacilities.length ? availableFacilities.map((facility) => <option key={facility.facility_id} value={facility.facility_id}>{facility.facility_name}</option>) : <option value="">Belum ada Pos AlongPoint</option>}</select></label>
      <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Layanan / barang pinjaman</span><select value={selectedItem?.pos_item_id || ""} disabled={!facilityItems.length} onChange={(event) => { setItemId(event.target.value); setUsePoints(false); }} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm">{facilityItems.length ? facilityItems.map((item) => <option key={item.pos_item_id} value={item.pos_item_id}>{item.item_type === "storage" ? "Penitipan barang · tarif otomatis" : `${item.name} · stok ${item.stock_qty}`}</option>) : <option value="">Layanan penitipan belum tersedia; muat ulang halaman</option>}</select></label>
      {selectedItem ? <>
        <Field label={`Jumlah (maks. ${maxQuantity})`} type="number" min="1" max={maxQuantity} step="1" value={quantity} onChange={(event) => setQuantity(Math.min(Math.max(1, Math.floor(Number(event.target.value) || 1)), maxQuantity))} disabled={maxQuantity < 1} required />
        <label className="flex items-center gap-2 rounded-xl bg-[#f6f8f4] p-3 text-xs text-[#617064]"><input type="checkbox" checked={usePoints && canRedeemPoints && payableBeforePoints > 0} disabled={!canRedeemPoints || Number(pointBalance) <= 0 || payableBeforePoints <= 0} onChange={(event) => setUsePoints(event.target.checked)} className="accent-[#4c8154]" />Tukar poin (saldo {Number(pointBalance).toLocaleString("id-ID")} · 1 poin = Rp1){!canRedeemPoints ? " · item tidak mendukung poin" : payableBeforePoints <= 0 ? " · tarif penitipan sudah gratis" : ""}</label>
        <div className="rounded-xl border border-[#edf0eb] p-3 text-xs"><p className="mb-2 font-bold text-[#536357]">{isStorage ? "Tarif penitipan otomatis" : "Rincian pembayaran"}</p><div className="space-y-1.5 text-[#77847a]">{isStorage ? <div className="flex justify-between gap-3"><span>{storageTariffLabel}</span><span className="shrink-0 font-semibold text-[#4b6e4c]">{currency(payableBeforePoints)}</span></div> : <><div className="flex justify-between"><span>{qty} × {currency(unitPrice)}</span><span>{currency(originalPriceTotal)}</span></div>{automaticDiscount > 0 && <div className="flex justify-between text-[#4c8056]"><span>Diskon VIP ({Number(membership?.discount_pct_snapshot || 0)}%)</span><span>−{currency(automaticDiscount)}</span></div>}</>}{pointsUsed > 0 && <div className="flex justify-between text-[#4c8056]"><span>Poin digunakan</span><span>−{currency(pointsUsed)}</span></div>}<div className="flex justify-between border-t border-dashed border-[#dfe6dc] pt-2 font-extrabold text-[#344438]"><span>Total bayar</span><span>{currency(finalCash)}</span></div></div></div>
      </> : <p className="rounded-xl bg-[#fffaf0] p-3 text-xs text-[#8c7953]">Fasilitas ini belum memiliki item pos aktif, sehingga belum dapat dipilih untuk booking.</p>}
      <div><p className="mb-2 text-xs font-bold text-[#526157]">Metode pembayaran sisa tagihan</p><div className="grid grid-cols-2 gap-2">{["qris", "cash"].map((method) => <button key={method} onClick={() => setPaymentMethod(method)} className={`rounded-lg py-2.5 text-xs font-bold uppercase ${paymentMethod === method ? "bg-[#eaf3e8] text-[#46764d]" : "bg-[#f5f6f3] text-[#818a82]"}`}>{method === "cash" ? "Tunai" : "QRIS"}</button>)}</div></div>
      <p className="text-[10px] leading-4 text-[#89948b]">{isStorage ? "Tarif dan kuota VIP diterapkan otomatis. Poin hanya memotong tarif setelah manfaat VIP." : "Diskon VIP dan poin diterapkan otomatis sesuai item yang dipilih."} Setiap unit menghasilkan QR booking 24 jam tersendiri.</p>
      <div className="flex justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={onClose}>Batal</Button><Button disabled={busy || !selectedItem || maxQuantity < 1} onClick={() => onConfirm({ facilityId: Number(facilityId), itemId: Number(selectedItem.pos_item_id), quantity: qty, usePoints: usePoints && canRedeemPoints, paymentMethod })}>{busy ? "Memproses..." : "Konfirmasi Pesanan"}</Button></div>
    </div>
  </Modal>;
}

function PosPage({ data, facilities = [], user, token, loading, onRefresh, notify }) {
  const [filter, setFilter] = useState("Semua");
  const [submitting, setSubmitting] = useState(false);
  const [bookingItem, setBookingItem] = useState(null);
  const [createdBookings, setCreatedBookings] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [qrBaseUrl, setQrBaseUrl] = useState(getQrBaseUrl);
  const [qrBaseUrlDraft, setQrBaseUrlDraft] = useState(qrBaseUrl);
  const [qrBaseUrlError, setQrBaseUrlError] = useState("");
  const membership = data.membership;
  const alongPointFacilities = facilities.filter(isAlongPoint);
  const posItems = data.items.filter((item) => ["storage", "equipment"].includes(item.item_type));
  const borrowingItems = posItems.filter((item) => item.item_type === "equipment");
  const hasStorageService = posItems.some((item) => item.item_type === "storage");
  const bookingFacilities = alongPointFacilities;
  const types = ["Semua", "storage_equipment"];
  const names = { storage_equipment: "Penitipan / Peminjaman" };
  const icons = { storage: Bookmark, equipment: Dumbbell };
  const shown = posItems.filter((item) => filter === "Semua"
    || filter === "storage_equipment" && ["storage", "equipment"].includes(item.item_type));
  const book = async (order) => {
    setSubmitting(true);
    try {
      const result = await request("/pos/bookings", { method: "POST", body: JSON.stringify(order) }, token);
      setBookingItem(null);
      setCreatedBookings(result.bookings || []);
      await onRefresh();
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      notify(`${result.quantity} booking berhasil dibuat. QR berlaku 24 jam.`);
      if (result.bookings?.[0]?.qrCode) await showReceipt(result.bookings[0].qrCode);
    } catch (error) { notify(error.message); } finally { setSubmitting(false); }
  };
  const showReceipt = async (code) => {
    try {
      const result = await request(`/pos/receipts?code=${encodeURIComponent(code)}`, {}, token);
      setReceipt(result.receipt);
    } catch (error) { notify(error.message); }
  };
  const saveQrBaseUrl = () => {
    try {
      const parsed = new URL(qrBaseUrlDraft.trim());
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
        throw new Error("Masukkan URL http:// atau https:// yang dapat dibuka dari perangkat pemindai.");
      }
      const normalized = parsed.origin;
      localStorage.setItem(QR_BASE_URL_STORAGE_KEY, normalized);
      setQrBaseUrl(normalized);
      setQrBaseUrlDraft(normalized);
      setQrBaseUrlError("");
      notify("Base URL QR disimpan untuk booking berikutnya.");
    } catch (error) {
      setQrBaseUrlError(error.message || "Base URL tidak valid.");
    }
  };
  return <div className="space-y-5"><div className="flex flex-wrap items-end justify-between gap-3"><div><Badge><Landmark size={12} /> POS FASILITAS LOKAL</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Pos & layanan fasilitas</h2><p className="mt-1 text-sm text-[#859087]">Pesan kebutuhan lari di area olahraga Sungailiat.</p></div><div className="rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#718075] shadow-sm">Saldo <strong className="ml-1 text-[#4c7851]">{Number(user.point_balance || 0).toLocaleString("id-ID")} poin</strong></div></div>
    <Panel><div className="flex items-start gap-3"><div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#edf5eb] text-[#54845b]"><QrCode size={17} /></div><div className="min-w-0 flex-1"><h3 className="text-sm font-extrabold text-[#3b4a3e]">Alamat QR untuk akses konfirmasi</h3><p className="mt-1 text-xs leading-5 text-[#849087]">QR membuka form verifikasi pada alamat ini. Gunakan alamat yang bisa dijangkau HP, misalnya IP LAN komputer dan port aplikasi. Default mengikuti alamat halaman saat ini ({window.location.origin}).</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><input aria-label="Base URL untuk QR" value={qrBaseUrlDraft} onChange={(event) => setQrBaseUrlDraft(event.target.value)} placeholder="http://192.168.1.10:5173" className="min-w-0 flex-1 rounded-xl border border-[#e2e8df] bg-white px-3.5 py-2.5 text-sm text-[#27382c] outline-none focus:border-[#70a47a] focus:ring-4 focus:ring-[#70a47a17]" /><Button onClick={saveQrBaseUrl}><Check size={14} />Simpan alamat</Button></div>{qrBaseUrlError && <p role="alert" className="mt-2 text-xs text-[#b35043]">{qrBaseUrlError}</p>}<p className="mt-2 break-all text-[10px] text-[#8b968d]">Alamat tersimpan: {qrBaseUrl} · URL QR: {qrBaseUrl}/verifikasi-pos?code=KODE_BOOKING</p></div></div></Panel>
    <div className="grid gap-5 xl:grid-cols-[1fr_310px]"><div><div className="mb-4 flex flex-wrap gap-2">{types.map((type) => <button key={type} onClick={() => setFilter(type)} className={`rounded-full px-3.5 py-2 text-xs font-bold ${filter === type ? "bg-[#326b45] text-white" : "bg-white text-[#778278]"}`}>{names[type] || type}</button>)}</div>{!loading && borrowingItems.length === 0 && hasStorageService && <p className="mb-3 rounded-xl border border-[#edf0eb] bg-white p-3 text-xs leading-5 text-[#77847a]">Barang pinjaman belum tersedia saat ini. Layanan penitipan tetap dapat dipesan langsung di Pos AlongPoint dengan tarif otomatis.</p>}{shown.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{shown.map((item) => {
      const Icon = icons[item.item_type] || Landmark;
      const quotaAvailable = item.item_type === "storage" && membership && Number(membership.remaining_storage_quota) > 0;
      const isStorage = item.item_type === "storage";
      const discounted = item.item_type === "equipment" && membership ? Math.floor(Number(item.price_idr) * Number(membership.discount_pct_snapshot) / 100) : 0;
      const displayedPrice = isStorage
        ? quotaAvailable ? 0 : membership ? STORAGE_MEMBER_RATE : STORAGE_NORMAL_RATE
        : Number(item.price_idr) - discounted;
      const inStock = isStorage || Number(item.stock_qty) > 0;
      return <Panel key={item.pos_item_id} className="flex flex-col"><div className="flex items-start justify-between"><div>{item.image_url ? <img src={item.image_url} alt={item.name} className="h-11 w-11 rounded-2xl object-cover" loading="lazy" /> : <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#eff5ed] text-[#5b865d]"><Icon size={20} /></div>}</div><Badge tone={inStock ? "green" : "coral"}>{isStorage ? "Layanan tersedia" : inStock ? `${item.stock_qty} tersedia` : "Stok kosong"}</Badge></div><h3 className="font-display mt-4 text-sm font-extrabold text-[#3b4b3f]">{item.name}</h3><p className="mt-1 text-[10px] text-[#929c93]">{item.facility_name} · {isStorage ? "Layanan penitipan" : "Barang pinjaman"}</p><div className="mt-4 flex items-end justify-between"><div><p className="text-lg font-extrabold text-[#426a49]">{currency(displayedPrice)}</p>{isStorage && <p className="text-[10px] text-[#91a092]">{quotaAvailable ? `Gratis · kuota tersisa ${Number(membership.remaining_storage_quota)} dari ${VIP_FREE_STORAGE_QUOTA}` : membership ? "Tarif Member VIP · kuota gratis habis" : "Tarif penitipan normal"}</p>}{!isStorage && discounted > 0 && <p className="text-[10px] text-[#91a092] line-through">{currency(item.price_idr)} · diskon {membership.discount_pct_snapshot}%</p>}</div>{quotaAvailable && <Badge tone="gold"><Bookmark size={10} />Kuota gratis</Badge>}</div>{!isStorage && !inStock && <p className="mt-3 text-[10px] text-[#a46b55]">Barang pinjaman ini belum tersedia untuk dipesan. Layanan penitipan dan barang lain tetap dapat dipilih.</p>}<Button className="mt-auto w-full pt-4" variant="soft" disabled={!inStock || submitting} onClick={() => setBookingItem(item)}>{!inStock ? "Belum tersedia" : isStorage ? "Pesan penitipan" : "Pesan barang"} {inStock && <ArrowRight size={14} />}</Button></Panel>;
    })}</div> : <Panel><EmptyState icon={Landmark} title={loading ? "Memuat item pos" : "Belum ada item tersedia"} text={loading ? "Sedang mengambil data item dan layanan dari pos." : "Item pos yang aktif akan tampil di sini."} /></Panel>}</div>
      <div className="space-y-4"><Panel><h3 className="font-display font-extrabold text-[#3b4a3e]">Tarif & poin booking</h3><p className="mt-2 text-xs leading-5 text-[#8b958c]">Tarif penitipan otomatis mengikuti status VIP dan sisa kuota. Tukar poin secara opsional untuk mengurangi sisa tagihan; perlengkapan VIP tetap mendapat diskon paket.</p><p className="mt-3 rounded-xl bg-[#f6f8f4] p-3 text-xs font-bold text-[#617064]">Saldo poin: {Number(user.point_balance || 0).toLocaleString("id-ID")} · 1 poin = Rp1</p></Panel>
        <Panel><div className="flex items-center justify-between"><h3 className="font-display font-extrabold text-[#3b4a3e]">Booking aktif</h3><Badge tone="gray">{data.items.length ? "QR 24 jam" : "—"}</Badge></div>{user && <Bookings token={token} notify={notify} refresh={onRefresh} />}</Panel>
      </div>
    </div>
    {bookingItem && <BookingOrderModal initialItem={bookingItem} items={posItems} facilities={bookingFacilities} membership={membership} pointBalance={user.point_balance} onClose={() => setBookingItem(null)} onConfirm={book} busy={submitting} />}
    {createdBookings.length > 0 && <Modal title="Booking berhasil dibuat" onClose={() => setCreatedBookings([])}><p className="text-xs leading-5 text-[#7c897e]">Simpan QR berikut untuk check-in. Setiap unit memiliki kode booking tersendiri.</p><div className="mt-4 max-h-[55vh] space-y-3 overflow-auto">{createdBookings.map((booking, index) => <div key={booking.bookingId} className="flex items-center gap-3 rounded-xl bg-[#f7f9f5] p-3"><BookingQRCode value={booking.qrCode} size={160} title={`QR booking ${index + 1}`} /><div className="min-w-0 flex-1"><p className="text-xs font-bold text-[#4b594d]">Booking #{booking.bookingId}</p><p className="mt-1 break-all text-[10px] text-[#69806b]">{booking.qrCode}</p><p className="mt-1 text-[10px] text-[#89948b]">Tagihan {currency(booking.finalCash)}</p><div className="mt-2 flex flex-wrap gap-1.5"><CopyCodeButton code={booking.qrCode} notify={notify} label="Salin QR" /><Button variant="soft" onClick={() => showReceipt(booking.qrCode)}><ReceiptText size={13} />Bukti struk</Button></div></div></div>)}</div><div className="mt-4 flex justify-end"><Button onClick={() => setCreatedBookings([])}>Tutup</Button></div></Modal>}
    {receipt && <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} notify={notify} />}
  </div>;
}

function Bookings({ token, notify, refresh }) {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try { setBookings((await request("/dashboard", {}, token)).bookings); } catch (error) { notify(error.message); } finally { setLoading(false); }
  }, [token, notify]);
  useEffect(() => { reload(); }, [reload]);
  const cancel = async (bookingId) => {
    try { await request(`/pos/bookings/${bookingId}/cancel`, { method: "POST" }, token); await reload(); await refresh(); window.dispatchEvent(new Event("alongjogging:notifications-refresh")); notify("Booking dibatalkan; stok, kuota, dan poin dikembalikan."); } catch (error) { notify(error.message); }
  };
  if (loading) return <p className="mt-4 text-xs text-[#89948b]">Memuat booking...</p>;
  if (!bookings.length) return <div className="mt-3 rounded-xl bg-[#f7f9f5] p-4 text-center text-xs text-[#8a958b]">Belum ada booking aktif.</div>;
  return <div className="mt-3 space-y-2">{bookings.map((booking) => {
    const checkedIn = ["checked_in", "completed"].includes(booking.status);
    return <div key={booking.booking_id} className="min-w-0 rounded-xl bg-[#f7f9f5] p-3"><div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><p className="break-words text-xs font-bold text-[#4b594d]">{booking.item_name}</p><p className="mt-1 break-words text-[10px] text-[#8a958b]">{booking.facility_name}</p></div><Badge tone={booking.status === "booked" ? "gold" : "green"}>{bookingStatusLabel(booking.status)}</Badge></div><div className="mt-3 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center"><div className="self-center sm:self-auto"><BookingQRCode value={booking.qr_code} size={144} title={`QR ${booking.item_name}`} /></div><div className="min-w-0 flex-1"><p className="break-all text-[10px] font-bold text-[#69806b]">{booking.qr_code}</p><p className="mt-1 text-[10px] text-[#89948b]">{currency(booking.final_cash_idr)}</p>{booking.status === "booked" && <p className="mt-1 text-[10px] text-[#89948b]">Sisa berlaku: <BookingCountdown expiresAt={booking.expires_at} /></p>}{booking.completed_at && <p className="mt-1 text-[10px] font-bold text-[#46764d]">Sudah Diambil · {new Date(String(booking.completed_at).replace(" ", "T")).toLocaleString("id-ID")}</p>}<div className="mt-2 flex flex-wrap gap-2"><CopyCodeButton code={booking.qr_code} notify={notify} label="Salin QR" />{checkedIn && booking.storage_code && <CopyCodeButton code={booking.storage_code} notify={notify} label="Salin penitipan" />}{checkedIn && booking.pickup_code && <CopyCodeButton code={booking.pickup_code} notify={notify} label="Salin pengambilan" />}</div></div></div>{checkedIn && booking.deposited_items && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-white p-2 text-[10px] text-[#617063]"><strong>Barang dititipkan:</strong> {booking.deposited_items}</p>}{checkedIn && booking.storage_code && <p className="mt-2 break-all rounded-lg bg-[#e9f3e7] px-2 py-1.5 text-[10px] font-extrabold text-[#48754d]">Kode Penitipan: {booking.storage_code}</p>}{checkedIn && booking.pickup_code && <p className="mt-1 break-all rounded-lg bg-[#e9f3e7] px-2 py-1.5 text-[10px] font-extrabold text-[#48754d]">Kode Pengambilan: {booking.pickup_code}</p>}{checkedIn && booking.pickup_code && <PickupQRCodeCard code={booking.pickup_code} bookingCode={booking.qr_code} size={168} />}{booking.status === "booked" && <button onClick={() => cancel(booking.booking_id)} className="mt-2 text-[10px] font-bold text-[#bd5d4d]">Batalkan booking</button>}</div>;
  })}</div>;
}

function VipPage({ membership, trialEligible, token, onRefresh, onSuccess }) {
  const [plans, setPlans] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState("qris");
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [trialMode, setTrialMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => { request("/subscription-plans").then(setPlans).catch((reason) => setError(reason.message)).finally(() => setLoadingPlans(false)); }, []);
  const subscribe = async () => {
    if (!selectedPlan) return;
    setBusy(true); setError("");
    try {
      await request("/subscriptions", { method: "POST", body: JSON.stringify({ planId: selectedPlan.plan_id, paymentMethod, trial: trialMode }) }, token);
      const user = await onRefresh();
      onSuccess(user);
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      setSelectedPlan(null);
    }
    catch (reason) { setError(reason.message); } finally { setBusy(false); }
  };
  return <div className="mx-auto max-w-[1000px] space-y-6"><div className="relative overflow-hidden rounded-[25px] bg-[#2a4331] px-6 py-8 text-white md:px-10"><div className="absolute -right-12 -top-20 h-64 w-64 rounded-full border-[46px] border-white/5" /><Badge tone="dark"><Crown size={12} />ALONGJOGGING VIP</Badge><h2 className="font-display mt-4 max-w-xl text-3xl font-extrabold leading-tight md:text-4xl">Lebih banyak ruang untuk tumbuh.</h2><p className="mt-3 max-w-lg text-sm leading-6 text-[#d0ddcf]">Dapatkan rekaman lintasan GPS, lencana VIP, prioritas pos, kuota penyimpanan gratis, dan pengalaman tanpa iklan pop-up.</p><div className="mt-5 flex flex-wrap gap-2">{["Rekaman GPS penuh", "Banner tanpa pop-up", "Diskon perlengkapan", "Kuota penyimpanan"].map((item) => <Badge key={item} tone="dark"><Check size={10} />{item}</Badge>)}</div></div>
    {membership ? <Panel><div className="flex items-center gap-4"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#fff1d2] text-[#bd892f]"><Crown size={22} /></div><div className="flex-1"><Badge tone="gold">VIP AKTIF</Badge><h3 className="font-display mt-2 text-lg font-extrabold text-[#39493d]">{membership.plan_name || "Member VIP"}</h3><p className="mt-1 text-xs text-[#829087]">Berlaku sampai {new Date(membership.ends_at).toLocaleDateString("id-ID")}</p></div></div><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-[#f7f9f5] p-3"><p className="text-[10px] font-bold text-[#8c978d]">SISA KUOTA SIMPAN</p><p className="mt-1 font-extrabold text-[#4c7551]">{membership.remaining_storage_quota} kali</p></div><div className="rounded-xl bg-[#f7f9f5] p-3"><p className="text-[10px] font-bold text-[#8c978d]">DISKON PERLENGKAPAN</p><p className="mt-1 font-extrabold text-[#4c7551]">{membership.discount_pct_snapshot}%</p></div></div></Panel> : <><div className="grid gap-4 md:grid-cols-2">{plans.map((plan) => <Panel key={plan.plan_id} className="relative overflow-hidden"><div className="absolute right-0 top-0 rounded-bl-xl bg-[#edf5eb] px-3 py-2 text-[10px] font-extrabold text-[#518157]">PAKET TERSEDIA</div><div className="grid h-11 w-11 place-items-center rounded-xl bg-[#eff5ed] text-[#56835a]"><Crown size={20} /></div><h3 className="font-display mt-4 text-lg font-extrabold text-[#344438]">{plan.name}</h3><p className="mt-2"><strong className="font-display text-3xl text-[#3f7047]">{currency(plan.price_idr)}</strong><span className="text-xs text-[#909a91]"> / {plan.duration_days} hari</span></p><div className="mt-4 space-y-2 text-xs text-[#718075]"><p><Check size={13} className="mr-2 inline text-[#5c8b60]" />Rekaman GPS lengkap & grafik progres</p><p><Check size={13} className="mr-2 inline text-[#5c8b60]" />{plan.free_storage_quota} kuota penyimpanan gratis</p><p><Check size={13} className="mr-2 inline text-[#5c8b60]" />Diskon {plan.equipment_discount_pct}% perlengkapan</p><p><Check size={13} className="mr-2 inline text-[#5c8b60]" />Banner saja, tanpa iklan pop-up</p><p><Sparkles size={13} className="mr-2 inline text-[#bd8a39]" />Free trial {plan.trial_days} hari</p></div><Button disabled={loadingPlans} onClick={() => { setSelectedPlan(plan); setTrialMode(false); setError(""); }} className="mt-5 w-full">{loadingPlans ? "Memuat..." : "Berlangganan"} <ArrowRight size={15} /></Button>{trialEligible && <Button variant="soft" onClick={() => { setSelectedPlan(plan); setTrialMode(true); setError(""); }} className="mt-2 w-full"><Sparkles size={14} />Mulai Free Trial</Button>}</Panel>)}</div>{loadingPlans ? <EmptyState icon={Crown} title="Memuat paket" text="Mengambil paket langganan terbaru." /> : !plans.length && <EmptyState icon={Crown} title="Belum ada paket aktif" text="Paket langganan yang diaktifkan admin akan tampil di sini." />}{error && !selectedPlan && <p role="alert" className="rounded-xl bg-[#fff0ed] p-3 text-sm text-[#b35043]">{error}</p>}</>}
    <div className="rounded-xl border border-[#ede9df] bg-[#fffdf8] p-4 text-xs leading-5 text-[#8a8067]"><CircleHelp size={14} className="mr-1.5 inline" />Aktivasi mencatat pilihan QRIS/tunai; pembayaran aktual dikonfirmasi di luar aplikasi.</div>
    {selectedPlan && <Modal title={trialMode ? "Konfirmasi free trial VIP" : "Konfirmasi langganan VIP"} onClose={() => { if (!busy) { setSelectedPlan(null); setError(""); } }}>
      <div className="rounded-xl bg-[#f5f8f3] p-4"><p className="font-display text-base font-extrabold text-[#344438]">{selectedPlan.name}</p><p className="mt-1 text-sm text-[#728075]">{trialMode ? `Gratis · ${Math.min(5, Math.max(3, Number(selectedPlan.trial_days)))} hari` : `${currency(selectedPlan.price_idr)} · ${selectedPlan.duration_days} hari`}</p><p className="mt-2 text-xs text-[#89948b]">Kuota penitipan {selectedPlan.free_storage_quota} kali · diskon perlengkapan {selectedPlan.equipment_discount_pct}%</p></div>
      {!trialMode && <div className="mt-4"><p className="mb-2 text-xs font-bold text-[#526157]">Metode pembayaran</p><div className="grid grid-cols-2 gap-2">{["qris", "cash"].map((method) => <button key={method} onClick={() => setPaymentMethod(method)} className={`rounded-lg py-2.5 text-xs font-bold uppercase ${paymentMethod === method ? "bg-[#eaf3e8] text-[#46764d]" : "bg-[#f5f6f3] text-[#818a82]"}`}>{method === "cash" ? "Tunai" : "QRIS"}</button>)}</div></div>}
      {error && <p role="alert" className="mt-3 rounded-xl bg-[#fff0ed] p-3 text-sm text-[#b35043]">{error}</p>}
      <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={() => setSelectedPlan(null)}>Batal</Button><Button disabled={busy} onClick={subscribe}>{busy ? "Memproses..." : trialMode ? "Aktifkan Free Trial" : "Konfirmasi & Berlangganan"}</Button></div>
    </Modal>}
  </div>;
}

function AdminPage({ data, token, onRefresh, notify }) {
  const [plan, setPlan] = useState(null);
  const [item, setItem] = useState(null);
  const [itemImageFile, setItemImageFile] = useState(null);
  const [itemImagePreview, setItemImagePreview] = useState("");
  const [accountModal, setAccountModal] = useState(null);
  const [communityDrafts, setCommunityDrafts] = useState({});
  const [ad, setAd] = useState(null);
  const [adImageMode, setAdImageMode] = useState("url");
  const [adMediaPreview, setAdMediaPreview] = useState("");
  const [spatial, setSpatial] = useState(null);
  const [spatialKind, setSpatialKind] = useState("route");
  const [spatialInputMode, setSpatialInputMode] = useState("manual");
  const [spatialCoordinates, setSpatialCoordinates] = useState([]);
  const [coordinatesText, setCoordinatesText] = useState("[]");
  const [checkpointIds, setCheckpointIds] = useState([]);
  const [attendant, setAttendant] = useState({ fullName: "", email: "", password: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!itemImageFile) {
      setItemImagePreview(item?.image_url || "");
      return undefined;
    }
    const previewUrl = URL.createObjectURL(itemImageFile);
    setItemImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [itemImageFile, item]);
  if (!data) return <div className="p-10 text-center text-sm text-[#839087]">Memuat dashboard admin...</div>;
  const alongPointFacilities = data.facilities.filter(isAlongPoint);
  const alongPointFacilityIds = new Set(alongPointFacilities.map((facility) => Number(facility.facility_id)));
  const borrowingItems = data.items.filter((current) => current.item_type === "equipment");
  const misplacedBorrowingItems = borrowingItems.filter((current) => !alongPointFacilityIds.has(Number(current.facility_id)));
  const formFacilities = alongPointFacilities;
  const dateInput = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const today = new Date();
  const defaultAdEnd = new Date(today);
  defaultAdEnd.setDate(defaultAdEnd.getDate() + 30);
  const createPlan = () => setPlan({ name: "Member VIP Bulanan", price_idr: 22000, duration_days: 30, trial_days: 4, free_storage_quota: 6, equipment_discount_pct: 25, ad_mode: "banner_only", is_active: 1 });
  const createAd = () => {
    setAdImageMode("url");
    setAdMediaPreview("");
    setError("");
    setAd({
      ad_title: "",
      ad_type: "",
      description: "",
      image_url: "",
      media_type: "image",
      target_url: "",
      start_date: dateInput(today),
      end_date: dateInput(defaultAdEnd),
    });
  };
  const createItem = (facilityId) => {
    setItemImageFile(null);
    setItem({
      facility_id: facilityId ?? alongPointFacilities[0]?.facility_id ?? "",
      item_type: "equipment",
      name: "",
      price_idr: 0,
      cost_price_idr: 0,
      stock_qty: 0,
      allow_point_redeem: 1,
      is_active: 1,
    });
  };
  const editItem = (current) => {
    setItemImageFile(null);
    setItem({
      ...current,
      item_type: "equipment",
      facility_id: alongPointFacilityIds.has(Number(current.facility_id))
        ? current.facility_id
        : alongPointFacilities[0]?.facility_id || "",
    });
  };
  const editSpatial = (kind, current = null) => {
    setSpatialKind(kind);
    setSpatial(current || {});
    setSpatialInputMode("manual");
    const coordinates = kind === "route"
      ? current?.route_path?.coordinates || []
      : kind === "zone"
        ? openPolygonRing(current?.boundary)
        : current?.location?.coordinates || [];
    setSpatialCoordinates(coordinates);
    setCoordinatesText(kind === "zone" ? JSON.stringify(coordinates.length ? [closePolygonRing(coordinates)] : [], null, 2) : JSON.stringify(coordinates, null, 2));
    setCheckpointIds(current?.checkpoints?.map((checkpoint) => String(checkpoint.facility_id)) || []);
    setError("");
  };
  const savePlan = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    for (const field of ["price_idr", "duration_days", "trial_days", "free_storage_quota", "equipment_discount_pct", "is_active"]) body[field] = Number(body[field]);
    try {
      await request(plan.plan_id ? `/admin/plans/${plan.plan_id}` : "/admin/plans", { method: plan.plan_id ? "PATCH" : "POST", body: JSON.stringify(body) }, token);
      setPlan(null); await onRefresh(); notify("Pengaturan paket diperbarui.");
    } catch (reason) { setError(reason.message); } finally { setSaving(false); }
  };
  const saveItem = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    for (const field of ["facility_id", "price_idr", "cost_price_idr", "allow_point_redeem", "is_active"]) body[field] = Number(body[field]);
    body.stock_qty = body.stock_qty === "" ? 0 : Number(body.stock_qty);
    const formData = new FormData();
    Object.entries(body).filter(([field]) => field !== "image").forEach(([field, value]) => formData.append(field, String(value)));
    if (itemImageFile) formData.append("image", itemImageFile);
    try {
      await request(item.pos_item_id ? `/admin/items/${item.pos_item_id}` : "/admin/items", { method: item.pos_item_id ? "PATCH" : "POST", body: formData }, token);
      setItem(null); setItemImageFile(null); await onRefresh(); notify("Item pos berhasil disimpan.");
    } catch (reason) { setError(reason.message); } finally { setSaving(false); }
  };
  const saveAd = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await request(ad.ad_id ? `/admin/ads/${ad.ad_id}` : "/admin/ads", {
        method: ad.ad_id ? "PATCH" : "POST",
        body: new FormData(event.currentTarget),
      }, token);
      setAd(null);
      setAdMediaPreview("");
      await onRefresh();
      notify("Banner iklan berhasil disimpan.");
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };
  const deleteAd = async (current) => {
    try {
      await request(`/admin/ads/${current.ad_id}`, { method: "DELETE" }, token);
      await onRefresh();
      notify("Iklan berhasil dihapus.");
    } catch (reason) {
      notify(reason.message);
    }
  };
  const deleteItem = async (current) => {
    try {
      await request(`/admin/items/${current.pos_item_id}`, { method: "DELETE" }, token);
      await onRefresh();
      notify(`Item "${current.name}" berhasil dihapus.`);
    } catch (reason) { notify(reason.message); }
  };
  const saveAttendant = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    try {
      await request("/admin/attendants", { method: "POST", body: JSON.stringify(attendant) }, token);
      setAttendant({ fullName: "", email: "", password: "" }); await onRefresh(); notify("Akun petugas berhasil dibuat.");
    } catch (reason) { setError(reason.message); } finally { setSaving(false); }
  };
  const openAccountModal = (current) => {
    setError("");
    setAccountModal(current);
  };
  const saveAccount = async (payload) => {
    setSaving(true);
    setError("");
    try {
      const updating = Boolean(accountModal.user_id);
      await request(accountModal.user_id ? `/admin/accounts/${accountModal.user_id}` : "/admin/accounts", {
        method: accountModal.user_id ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      }, token);
      setAccountModal(null);
      notify(updating ? "Akun berhasil diperbarui." : "Akun berhasil dibuat.");
      try { await onRefresh(); }
      catch (reason) { notify(`Akun tersimpan, tetapi daftar terbaru gagal dimuat: ${reason.message}`); }
    } catch (reason) {
      setError(reason.message);
      throw reason;
    } finally { setSaving(false); }
  };
  const deleteAccount = async (current) => {
    try {
      await request(`/admin/accounts/${current.user_id}`, { method: "DELETE" }, token);
      await onRefresh();
      notify(`Akun ${current.full_name} berhasil dihapus.`);
    } catch (reason) { notify(reason.message); }
  };
  const saveCommunityPost = async (post) => {
    try {
      await request(`/admin/album/${post.post_id}`, {
        method: "PATCH",
        body: JSON.stringify({ caption: communityDrafts[post.post_id] ?? post.caption ?? "" }),
      }, token);
      setCommunityDrafts((current) => { const next = { ...current }; delete next[post.post_id]; return next; });
      notify("Postingan Album Kite diperbarui.");
      try { await onRefresh(); }
      catch (reason) { notify(`Postingan tersimpan, tetapi daftar terbaru gagal dimuat: ${reason.message}`); }
    } catch (reason) { notify(reason.message); }
  };
  const deleteCommunityPost = async (post) => {
    try {
      await request(`/admin/album/${post.post_id}`, { method: "DELETE" }, token);
      notify("Postingan Album Kite dihapus.");
      try { await onRefresh(); }
      catch (reason) { notify(`Postingan dihapus, tetapi daftar terbaru gagal dimuat: ${reason.message}`); }
    } catch (reason) { notify(reason.message); }
  };
  const saveSpatial = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const form = new FormData(event.currentTarget);
      const body = Object.fromEntries(form.entries());
      const parseCoordinates = () => {
        try { return JSON.parse(coordinatesText); }
        catch { throw new Error("Koordinat harus berupa JSON yang valid."); }
      };
      if (spatialKind === "route") {
        body.coordinates = spatialInputMode === "easy" ? spatialCoordinates : parseCoordinates();
        body.zone_id = Number(body.zone_id) || null;
        body.distance_km = Number(body.distance_km) || 0;
        body.checkpoints = checkpointIds.map((facilityId, index) => ({ facility_id: Number(facilityId), sequence_order: index + 1 }));
      } else if (spatialKind === "zone") {
        const parsed = spatialInputMode === "easy" ? [closePolygonRing(spatialCoordinates)] : parseCoordinates();
        const rings = parsed?.type === "Polygon" ? parsed.coordinates : parsed;
        if (!Array.isArray(rings)) throw new Error("Koordinat polygon harus berupa daftar ring.");
        body.coordinates = rings.map(closePolygonRing);
      } else {
        body.zone_id = Number(body.zone_id) || null;
        body.location = spatialInputMode === "easy"
          ? spatialCoordinates
          : [Number(body.longitude), Number(body.latitude)];
        body.is_operational = Number(body.is_operational);
        delete body.longitude;
        delete body.latitude;
      }
      const collection = { route: "routes", zone: "zones", facility: "facilities" }[spatialKind];
      const idKey = { route: "route_id", zone: "zone_id", facility: "facility_id" }[spatialKind];
      await request(`/admin/${collection}${spatial[idKey] ? `/${spatial[idKey]}` : ""}`, {
        method: spatial[idKey] ? "PATCH" : "POST",
        body: JSON.stringify(body),
      }, token);
      setSpatial(null);
      const savedLabel = spatialKind === "route" ? "Rute" : spatialKind === "zone" ? "Zona" : "Pos/Fasilitas";
      try {
        await onRefresh();
      } catch (refreshError) {
        notify(`${savedLabel} tersimpan, tetapi daftar terbaru gagal dimuat: ${refreshError.message}`);
        return;
      }
      notify(`${savedLabel} berhasil disimpan dan daftar fasilitas telah diperbarui.`);
    } catch (reason) { setError(reason.message); } finally { setSaving(false); }
  };
  const setEasyCoordinates = (coordinates) => {
    setSpatialCoordinates(coordinates);
    if (spatialKind === "zone") setCoordinatesText(JSON.stringify(coordinates.length ? [closePolygonRing(coordinates)] : [], null, 2));
    else setCoordinatesText(JSON.stringify(coordinates, null, 2));
  };
  const changeManualCoordinates = (value) => {
    setCoordinatesText(value);
    try {
      const parsed = JSON.parse(value);
      if (spatialKind === "route") {
        const points = parsed?.type === "LineString" ? parsed.coordinates : parsed;
        if (Array.isArray(points)) setSpatialCoordinates(points);
      } else if (spatialKind === "zone") {
        setSpatialCoordinates(openPolygonRing(parsed));
      }
    } catch {
      return;
    }
  };
  const setManualPoint = (index, value) => {
    const coordinates = [...spatialCoordinates];
    coordinates[index] = value === "" ? "" : Number(value);
    setSpatialCoordinates(coordinates);
    setCoordinatesText(JSON.stringify(coordinates, null, 2));
  };
  const deleteSpatial = async (kind, current) => {
    const collection = { route: "routes", zone: "zones", facility: "facilities" }[kind];
    const idKey = { route: "route_id", zone: "zone_id", facility: "facility_id" }[kind];
    try {
      await request(`/admin/${collection}/${current[idKey]}`, { method: "DELETE" }, token);
      await onRefresh();
      notify("Data berhasil dihapus.");
    } catch (reason) { notify(reason.message); }
  };
  const statCards = [
    ["Warga Terdaftar", data.stats.warga || 0, Users, "text-[#4d8052] bg-[#edf5eb]"],
    ["Sesi Jogging", data.stats.total_activities || 0, Footprints, "text-[#b8793e] bg-[#fff3e5]"],
    ["Booking Aktif", data.stats.active_bookings || 0, QrCode, "text-[#7260a3] bg-[#f0edfa]"],
    ["Album Kite", data.stats.community_posts || 0, ImagePlus, "text-[#4c7ea2] bg-[#eaf4fb]"],
  ];
  return <div className="space-y-5"><div className="flex flex-wrap items-end justify-between gap-3"><div><Badge tone="dark"><ShieldCheck size={12} /> ADMINISTRATOR</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Ringkasan platform</h2><p className="mt-1 text-sm text-[#859087]">Kelola akun, aktivitas warga, pos, dan Album Kite.</p></div><button type="button" onClick={onRefresh} aria-label="Refresh dashboard admin" title="Refresh dashboard admin" className="grid h-10 w-10 place-items-center rounded-xl border border-[#e7ebe5] bg-white text-[#728074] hover:text-[#4c7851]"><RefreshCw size={16} /></button></div>
    <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">{statCards.map(([label, value, Icon, tint]) => <div key={label} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-[#e9ede7] bg-white px-3 py-2.5"><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tint}`}><Icon size={15} /></span><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-semibold text-[#879188]">{label}</span><span className="block text-base font-extrabold leading-tight text-[#3d4d40]">{Number(value).toLocaleString("id-ID")}</span></span></div>)}</div>
    {error && <p role="alert" className="rounded-xl bg-[#fff0ed] p-3 text-sm text-[#b35043]">{error}</p>}
    <div className="grid gap-3 xl:grid-cols-2">
      <details className="group min-w-0 rounded-2xl border border-[#e8ece5] bg-white">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 px-4 py-3 [&::-webkit-details-marker]:hidden"><Users size={16} className="shrink-0 text-[#4d8052]" /><span className="min-w-0 flex-1 text-sm font-extrabold text-[#3b4b3f]">Warga Terdaftar & Akun Admin</span><Badge tone="gray">{data.accounts.length}</Badge><ChevronDown size={15} className="shrink-0 text-[#8a958b] transition group-open:rotate-180" /></summary>
        <div className="border-t border-[#edf0eb] p-3">
          <div className="mb-2 flex flex-wrap gap-2"><Button variant="soft" className="px-3 py-2 text-[10px]" onClick={() => openAccountModal({ role: "WARGA" })}><Plus size={12} />Tambah Warga</Button><Button variant="soft" className="px-3 py-2 text-[10px]" onClick={() => openAccountModal({ role: "ADMIN" })}><ShieldCheck size={12} />Tambah Admin</Button></div>
          <div className="max-h-72 space-y-1.5 overflow-y-auto">{data.accounts.length ? data.accounts.map((current) => <div key={current.user_id} className="flex min-w-0 items-center gap-2 rounded-lg bg-[#f8faf6] px-2.5 py-2"><Avatar name={current.full_name} photoUrl={current.profile_photo_url} small /><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-bold text-[#455348]">{current.full_name}</p><p className="truncate text-[9px] text-[#89948b]">{current.email} · @{current.username || "belum ada username"}</p></div><Badge tone={current.role === "ADMIN" ? "gold" : "gray"}>{current.role === "ADMIN" ? "Admin" : "Warga"}</Badge><button type="button" aria-label={`Edit ${current.full_name}`} onClick={() => openAccountModal(current)} className="rounded-lg p-2 text-[#648167] hover:bg-white"><Settings2 size={14} /></button><button type="button" aria-label={`Hapus ${current.full_name}`} disabled={Number(current.user_id) === Number(data.currentAdminId)} onClick={() => window.confirm(`Hapus akun ${current.full_name}? Data terkait akan ikut dihapus. Booking aktif harus diselesaikan atau dibatalkan terlebih dahulu.`) && deleteAccount(current)} className="rounded-lg p-2 text-[#b36a5b] hover:bg-white disabled:cursor-not-allowed disabled:opacity-30"><X size={14} /></button></div>) : <p className="py-4 text-center text-xs text-[#89948b]">Belum ada akun.</p>}</div>
        </div>
      </details>
      <details className="group min-w-0 rounded-2xl border border-[#e8ece5] bg-white">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 px-4 py-3 [&::-webkit-details-marker]:hidden"><Footprints size={16} className="shrink-0 text-[#b8793e]" /><span className="min-w-0 flex-1 text-sm font-extrabold text-[#3b4b3f]">Sesi Jogging Terbaru</span><Badge tone="gray">{data.recentSessions.length}</Badge><ChevronDown size={15} className="shrink-0 text-[#8a958b] transition group-open:rotate-180" /></summary>
        <div className="max-h-80 divide-y divide-[#eff1ed] overflow-y-auto border-t border-[#edf0eb] px-3">{data.recentSessions.length ? data.recentSessions.map((session) => <div key={session.activity_id} className="flex min-w-0 items-center gap-2 py-2"><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-bold text-[#455348]">{session.full_name} · {session.activityMode === "cycling" ? "Bersepeda" : session.activityMode === "walking" ? "Jalan kaki" : "Jogging"}</p><p className="mt-0.5 text-[9px] text-[#89948b]">{Number(session.distanceKm || 0).toFixed(2)} km · {Number(session.durationMinutes || 0)} menit · {session.avgPace || "—"} /km</p></div><span className="shrink-0 text-[9px] text-[#89948b]">{new Date(session.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}</span></div>) : <p className="py-4 text-center text-xs text-[#89948b]">Belum ada sesi joging.</p>}</div>
      </details>
      <details className="group min-w-0 rounded-2xl border border-[#e8ece5] bg-white">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 px-4 py-3 [&::-webkit-details-marker]:hidden"><QrCode size={16} className="shrink-0 text-[#7260a3]" /><span className="min-w-0 flex-1 text-sm font-extrabold text-[#3b4b3f]">Booking Aktif</span><Badge tone="gray">{data.stats.active_bookings || 0}</Badge><ChevronDown size={15} className="shrink-0 text-[#8a958b] transition group-open:rotate-180" /></summary>
        <div className="max-h-80 space-y-1.5 overflow-y-auto border-t border-[#edf0eb] p-3">{data.activeBookings.length ? data.activeBookings.map((booking) => {
          const deposit = booking.item_type === "storage";
          const status = booking.status === "booked" ? "Belum Digunakan" : booking.status === "checked_in" ? deposit ? "Dititip" : "Dipinjam" : deposit ? "Sudah Diambil" : "Selesai Dipinjam";
          const statusTone = booking.status === "completed" ? "green" : booking.status === "checked_in" ? "gold" : "gray";
          return <div key={booking.booking_id} className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-lg bg-[#f8faf6] px-2.5 py-2"><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-bold text-[#455348]">{booking.item_name} · {booking.full_name}</p><p className="truncate text-[9px] text-[#89948b]">{booking.facility_name} · {currency(booking.final_cash_idr)}{booking.deposited_items ? ` · Barang: ${booking.deposited_items}` : ""}</p></div><Badge tone={deposit ? "gold" : "gray"}>{deposit ? "Penitipan" : "Peminjaman"}</Badge><Badge tone={statusTone}>{status}</Badge></div>;
        }) : <p className="py-4 text-center text-xs text-[#89948b]">Belum ada booking aktif atau terbaru.</p>}</div>
      </details>
      <details className="group min-w-0 rounded-2xl border border-[#e8ece5] bg-white">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 px-4 py-3 [&::-webkit-details-marker]:hidden"><ImagePlus size={16} className="shrink-0 text-[#4c7ea2]" /><span className="min-w-0 flex-1 text-sm font-extrabold text-[#3b4b3f]">Album Kite · Moderasi</span><Badge tone="gray">{data.communityPosts.length}</Badge><ChevronDown size={15} className="shrink-0 text-[#8a958b] transition group-open:rotate-180" /></summary>
        <div className="max-h-96 space-y-2 overflow-y-auto border-t border-[#edf0eb] p-3">{data.communityPosts.length ? data.communityPosts.map((post) => <div key={post.post_id} className="flex min-w-0 items-start gap-2 rounded-lg bg-[#f8faf6] p-2"><img src={post.photo_url} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" loading="lazy" /><div className="min-w-0 flex-1"><p className="truncate text-[10px] font-bold text-[#455348]">{post.full_name} · {Number(post.like_count)} suka</p><textarea value={communityDrafts[post.post_id] ?? post.caption ?? ""} onChange={(event) => setCommunityDrafts((current) => ({ ...current, [post.post_id]: event.target.value }))} rows={2} maxLength={2000} aria-label={`Caption Album Kite dari ${post.full_name}`} className="mt-1 w-full resize-y rounded-lg border border-[#e2e8df] bg-white px-2 py-1.5 text-[10px] text-[#5d6a60]" /><div className="mt-1 flex justify-end gap-1.5"><Button variant="secondary" className="px-2 py-1 text-[9px]" disabled={(communityDrafts[post.post_id] ?? post.caption ?? "") === (post.caption ?? "")} onClick={() => saveCommunityPost(post)}>Simpan teks</Button><Button variant="danger" className="px-2 py-1 text-[9px]" onClick={() => window.confirm(`Hapus postingan Album Kite dari ${post.full_name}?`) && deleteCommunityPost(post)}><X size={11} />Hapus</Button></div></div></div>) : <p className="py-4 text-center text-xs text-[#89948b]">Album Kite belum memiliki postingan.</p>}</div>
      </details>
    </div>
    <div className="grid gap-5 xl:grid-cols-2"><Panel><div className="flex items-start justify-between"><div><h3 className="font-display font-extrabold text-[#36463a]">Paket langganan</h3><p className="mt-1 text-xs text-[#89948b]">Harga dan manfaat VIP</p></div><Button onClick={createPlan} variant="soft"><Plus size={14} />Tambah paket</Button></div><div className="mt-4 space-y-3">{data.plans.length ? data.plans.map((current) => <div key={current.plan_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#edf0eb] p-3.5"><div><div className="flex items-center gap-2"><p className="text-sm font-bold text-[#455348]">{current.name}</p><Badge tone={current.is_active ? "green" : "gray"}>{current.is_active ? "Aktif" : "Nonaktif"}</Badge></div><p className="mt-1 text-xs text-[#879188]">{currency(current.price_idr)} · {current.duration_days} hari · trial {current.trial_days} hari</p><p className="mt-1 text-[10px] text-[#9aa39b]">Kuota {current.free_storage_quota} · Diskon {current.equipment_discount_pct}%</p></div><Button variant="secondary" onClick={() => setPlan(current)}><Settings2 size={14} />Atur</Button></div>) : <EmptyState icon={Crown} title="Belum ada paket" text="Tambahkan paket langganan untuk menampilkannya di aplikasi." />}</div></Panel>
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h3 className="font-display font-extrabold text-[#36463a]">Daftar barang pinjaman</h3><p className="mt-1 text-xs text-[#89948b]">Kelola barang yang dapat dipinjam di Pos AlongPoint. Stok 0 diperbolehkan.</p></div>
          <Button onClick={() => createItem()} variant="soft" disabled={!alongPointFacilities.length}><Plus size={14} />Tambah barang</Button>
        </div>
        <div className="mt-4 max-h-[520px] space-y-4 overflow-auto">
          {alongPointFacilities.length ? alongPointFacilities.map((facility) => {
            const facilityItems = borrowingItems.filter((current) => Number(current.facility_id) === Number(facility.facility_id));
            return <section key={facility.facility_id} className="rounded-xl border border-[#edf0eb] p-3">
              <div className="mb-3 flex items-center justify-between gap-2"><h4 className="text-xs font-extrabold text-[#455348]">{facility.facility_name}</h4><button type="button" onClick={() => createItem(facility.facility_id)} className="inline-flex items-center gap-1 rounded-lg bg-[#eaf3e8] px-2.5 py-1.5 text-[10px] font-bold text-[#47774e]"><Plus size={12} />Tambah barang</button></div>
              {facilityItems.length ? <div className="space-y-2">{facilityItems.map((current) => <div key={current.pos_item_id} className="flex items-center justify-between gap-2 rounded-lg bg-[#f8faf6] p-3">{current.image_url ? <img src={current.image_url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" loading="lazy" /> : <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#edf5eb] text-[#648167]"><Dumbbell size={16} /></div>}<div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#455348]">{current.name}</p><p className="mt-1 text-[10px] text-[#879188]">{Number(current.stock_qty) > 0 ? `Stok ${current.stock_qty}` : "Stok kosong"} · {Number(current.is_active) === 1 ? "Aktif" : "Nonaktif"}</p><p className="mt-1 text-[10px] text-[#879188]">{currency(current.price_idr)} · modal {currency(current.cost_price_idr)}</p></div><div className="flex shrink-0 gap-1"><Button variant="secondary" className="px-3" aria-label={`Edit ${current.name}`} onClick={() => editItem(current)}><Settings2 size={14} /></Button><Button variant="danger" className="px-3" aria-label={`Hapus ${current.name}`} onClick={() => window.confirm(`Hapus barang "${current.name}" dari ${facility.facility_name}?`) && deleteItem(current)}><X size={14} /></Button></div></div>)}</div> : <EmptyState icon={Store} title="Daftar barang pinjaman masih kosong" text="Belum ada barang pinjaman di pos ini. Daftar boleh tetap kosong dan dapat ditambahkan kapan saja." action={<Button variant="soft" onClick={() => createItem(facility.facility_id)}><Plus size={13} />Tambah barang</Button>} />}
            </section>;
          }) : <EmptyState icon={Store} title="Belum ada Pos AlongPoint" text="Buat Pos AlongPoint terlebih dahulu sebelum menambahkan daftar barang." />}
          {misplacedBorrowingItems.length > 0 && <div className="rounded-xl border border-[#f1dfbf] bg-[#fffaf0] p-3"><p className="text-xs font-bold text-[#806b42]">Barang pinjaman terhubung ke fasilitas umum</p><p className="mt-1 text-[10px] leading-4 text-[#897952]">Pindahkan barang berikut ke Pos AlongPoint agar dapat dikelola dan dipesan kembali.</p><div className="mt-2 space-y-2">{misplacedBorrowingItems.map((current) => <div key={current.pos_item_id} className="flex items-center justify-between gap-2"><span className="truncate text-[10px] text-[#6f6248]">{current.name} · {current.facility_name}</span><Button variant="secondary" className="px-2 py-1 text-[10px]" disabled={!alongPointFacilities.length} onClick={() => editItem(current)}>Pindahkan</Button></div>)}</div></div>}
        </div>
      </Panel></div>
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-display font-extrabold text-[#36463a]">Banner & iklan promosi</h3><p className="mt-1 text-xs text-[#89948b]">Kelola gambar/video, deskripsi detail, tautan tujuan, dan periode tayang untuk warga.</p></div>
        <Button onClick={createAd} variant="soft"><Plus size={14} />Tambah iklan</Button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {data.ads?.length ? data.ads.map((current) => {
          const todayText = dateInput(new Date());
          const starts = String(current.start_date).slice(0, 10);
          const ends = String(current.end_date).slice(0, 10);
          const active = starts <= todayText && ends >= todayText;
          return <div key={current.ad_id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#edf0eb] bg-white shadow-sm transition hover:shadow-md sm:flex-row">
            <AdvertisementMedia ad={current} controls={current.media_type === "video"} className="h-40 w-full shrink-0 object-cover sm:h-auto sm:min-h-36 sm:w-40" />
            <div className="flex min-w-0 flex-1 flex-col p-3">
              <div className="flex flex-wrap items-center gap-2"><p className="min-w-0 flex-1 break-words text-sm font-bold text-[#455348]">{current.ad_title}</p><Badge tone={active ? "green" : "gray"}>{active ? "Tayang" : "Terjadwal / selesai"}</Badge></div>
              <p className="mt-1 text-[10px] text-[#879188]">{current.ad_type} · {current.media_type === "video" ? "Video" : "Gambar"} · {starts} — {ends}</p>
              {current.description && <p className="mt-2 line-clamp-2 whitespace-pre-wrap text-[11px] leading-5 text-[#728075]">{current.description}</p>}
              {current.target_url && <p className="mt-1 break-all text-[10px] text-[#69806b]">{current.target_url}</p>}
              <div className="mt-auto flex flex-wrap gap-2 pt-3"><Button variant="secondary" onClick={() => { setError(""); setAdImageMode(current.image_url.startsWith("/uploads/ads/") ? "upload" : "url"); setAdMediaPreview(current.image_url); setAd({ ...current, start_date: starts, end_date: ends }); }}><Settings2 size={13} />Edit iklan</Button><Button variant="danger" onClick={() => window.confirm(`Hapus iklan "${current.ad_title}"?`) && deleteAd(current)}><X size={13} />Hapus</Button></div>
            </div>
          </div>;
        }) : <EmptyState icon={ImagePlus} title="Belum ada banner iklan" text="Tambahkan iklan untuk menampilkan banner promosi di aplikasi pengguna." action={<Button variant="soft" onClick={createAd}><Plus size={13} />Isi banner pertama</Button>} />}
      </div>
    </Panel>
    <div className="grid gap-5 xl:grid-cols-3">
      <Panel><div className="flex items-start justify-between gap-2"><div><h3 className="font-display font-extrabold text-[#36463a]">Rute joging</h3><p className="mt-1 text-xs text-[#89948b]">LINESTRING & checkpoint</p></div><Button onClick={() => editSpatial("route")} variant="soft"><Plus size={14} />Tambah</Button></div><div className="mt-4 space-y-2">{data.routes.length ? data.routes.map((current) => <div key={current.route_id} className="flex items-center gap-2 rounded-xl border border-[#edf0eb] p-3"><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#455348]">{current.route_name}</p><p className="mt-1 text-[10px] text-[#879188]">{current.difficulty_level} · {(Number(current.distance_km) > 0 ? Number(current.distance_km) : distanceOf(current)).toFixed(2)} km · {current.checkpoints.length} checkpoint</p></div><button aria-label={`Edit ${current.route_name}`} onClick={() => editSpatial("route", current)} className="rounded-lg p-2 text-[#648167] hover:bg-[#f1f5ef]"><Settings2 size={15} /></button><button aria-label={`Hapus ${current.route_name}`} onClick={() => window.confirm(`Hapus rute ${current.route_name}?`) && deleteSpatial("route", current)} className="rounded-lg p-2 text-[#b36a5b] hover:bg-[#fff1ed]"><X size={15} /></button></div>) : <EmptyState icon={Route} title="Belum ada rute" text="Tambahkan rute joging pertama." />}</div></Panel>
      <Panel><div className="flex items-start justify-between gap-2"><div><h3 className="font-display font-extrabold text-[#36463a]">Zona olahraga</h3><p className="mt-1 text-xs text-[#89948b]">Area POLYGON</p></div><Button onClick={() => editSpatial("zone")} variant="soft"><Plus size={14} />Tambah</Button></div><div className="mt-4 space-y-2">{data.zones.length ? data.zones.map((current) => <div key={current.zone_id} className="flex items-center gap-2 rounded-xl border border-[#edf0eb] p-3"><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#455348]">{current.zone_name}</p><p className="mt-1 truncate text-[10px] text-[#879188]">{current.zone_description || "Tanpa deskripsi"}</p></div><button aria-label={`Edit ${current.zone_name}`} onClick={() => editSpatial("zone", current)} className="rounded-lg p-2 text-[#648167] hover:bg-[#f1f5ef]"><Settings2 size={15} /></button><button aria-label={`Hapus ${current.zone_name}`} onClick={() => window.confirm(`Hapus zona ${current.zone_name}?`) && deleteSpatial("zone", current)} className="rounded-lg p-2 text-[#b36a5b] hover:bg-[#fff1ed]"><X size={15} /></button></div>) : <EmptyState icon={Landmark} title="Belum ada zona" text="Tambahkan zona olahraga pertama." />}</div></Panel>
      <Panel><div className="flex items-start justify-between gap-2"><div><h3 className="font-display font-extrabold text-[#36463a]">Lokasi peta</h3><p className="mt-1 text-xs text-[#89948b]">Pisahkan Pos AlongPoint dan fasilitas umum</p></div><Button onClick={() => editSpatial("facility")} variant="soft"><Plus size={14} />Tambah</Button></div><div className="mt-4 max-h-[360px] space-y-2 overflow-auto">{data.facilities.length ? data.facilities.map((current) => <div key={current.facility_id} className="flex items-center gap-2 rounded-xl border border-[#edf0eb] p-3"><div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${isAlongPoint(current) ? "bg-[#fff1df] text-[#c87936]" : "bg-[#edf5eb] text-[#54845b]"}`}>{isAlongPoint(current) ? <Store size={16} /> : <Landmark size={16} />}</div><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#455348]">{current.facility_name}</p><p className="mt-1 text-[10px] text-[#879188]">{facilityCategoryLabel(current.category)} · {Number(current.is_operational) === 1 ? "Beroperasi" : "Tidak beroperasi"}</p></div><button aria-label={`Edit ${current.facility_name}`} onClick={() => editSpatial("facility", current)} className="rounded-lg p-2 text-[#648167] hover:bg-[#f1f5ef]"><Settings2 size={15} /></button><button aria-label={`Hapus ${current.facility_name}`} onClick={() => window.confirm(`Hapus lokasi ${current.facility_name}?`) && deleteSpatial("facility", current)} className="rounded-lg p-2 text-[#b36a5b] hover:bg-[#fff1ed]"><X size={15} /></button></div>) : <EmptyState icon={MapPin} title="Belum ada lokasi" text="Tambahkan Pos AlongPoint atau fasilitas umum pertama." />}</div></Panel>
    </div>
    <div className="grid gap-5 xl:grid-cols-[1fr_1fr]"><Panel><h3 className="font-display font-extrabold text-[#36463a]">Tambah akun petugas</h3><p className="mt-1 text-xs text-[#89948b]">Petugas mendapat akses pemindai QR dan tiket.</p><form onSubmit={saveAttendant} className="mt-4 grid gap-3 sm:grid-cols-2"><Field className="sm:col-span-2" label="Nama lengkap" value={attendant.fullName} onChange={(event) => setAttendant({ ...attendant, fullName: event.target.value })} required minLength={2} /><Field label="Email" type="email" value={attendant.email} onChange={(event) => setAttendant({ ...attendant, email: event.target.value })} required /><Field label="Kata sandi" type="password" minLength={8} value={attendant.password} onChange={(event) => setAttendant({ ...attendant, password: event.target.value })} required /><div className="sm:col-span-2"><Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Buat akun petugas"} <ArrowRight size={14} /></Button></div></form>{data.attendants.length > 0 && <p className="mt-4 border-t border-[#edf0eb] pt-3 text-xs text-[#7c897e]">{data.attendants.length} petugas terdaftar: {data.attendants.map((person) => person.full_name).join(", ")}</p>}</Panel>
      <Panel className="bg-[#f8faf6]"><div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#658567]"><CircleHelp size={18} /></div><h3 className="font-display font-extrabold text-[#36463a]">Otomasi & catatan</h3></div><ul className="mt-4 space-y-3 text-xs leading-5 text-[#778479]"><li><CheckCircle2 size={14} className="mr-2 inline text-[#5e8b63]" />Free trial 3–5 hari diberikan otomatis setelah sesi joging ke-3.</li><li><CheckCircle2 size={14} className="mr-2 inline text-[#5e8b63]" />Kuota dan diskon dicatat sebagai snapshot saat langganan dibuat.</li><li><CheckCircle2 size={14} className="mr-2 inline text-[#5e8b63]" />Booking kedaluwarsa setelah 24 jam; stok, kuota, dan poin dipulihkan saat diakses kembali.</li><li><CheckCircle2 size={14} className="mr-2 inline text-[#5e8b63]" />Harga item berlaku per fasilitas yang dipilih.</li></ul></Panel></div>
    {spatial && <Modal title={`${spatial[`${spatialKind}_id`] ? "Atur" : "Tambah"} ${spatialKind === "route" ? "rute joging" : spatialKind === "zone" ? "zona olahraga" : "pos/fasilitas"}`} onClose={() => setSpatial(null)}>
      {error && <p role="alert" className="mb-3 rounded-xl bg-[#fff0ed] p-3 text-xs text-[#b35043]">{error}</p>}
      <form onSubmit={saveSpatial} className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-wrap gap-2 sm:col-span-2" role="group" aria-label="Mode input koordinat">
          <button type="button" onClick={() => setSpatialInputMode("manual")} className={`rounded-lg px-3 py-2 text-xs font-bold ${spatialInputMode === "manual" ? "bg-[#326b45] text-white" : "bg-[#f1f4ef] text-[#718075]"}`}>Input Manual Lat/Lng</button>
          <button type="button" onClick={() => setSpatialInputMode("easy")} className={`rounded-lg px-3 py-2 text-xs font-bold ${spatialInputMode === "easy" ? "bg-[#326b45] text-white" : "bg-[#f1f4ef] text-[#718075]"}`}>Mode Mudah di Peta</button>
        </div>
        {spatialKind === "route" && <>
          <Field className="sm:col-span-2" label="Nama rute" name="route_name" defaultValue={spatial.route_name} required maxLength={100} />
          <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Zona</span><select name="zone_id" defaultValue={spatial.zone_id || ""} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm"><option value="">Tanpa zona</option>{data.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}</select></label>
          <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Kesulitan</span><select name="difficulty_level" defaultValue={spatial.difficulty_level || "Mudah"} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm"><option>Mudah</option><option>Sedang</option><option>Sulit</option></select></label>
          <Field label="Jarak (km, 0 = hitung otomatis)" name="distance_km" type="number" min="0" step="0.01" defaultValue={spatial.distance_km || 0} />
          {spatialInputMode === "easy" ? <div className="sm:col-span-2"><SpatialMapPicker kind="route" coordinates={spatialCoordinates} onChange={setEasyCoordinates} /><p className="mt-1 text-[10px] text-[#829087]">Klik untuk titik awal, belokan, dan akhir. Jarak garis dihitung otomatis jika jarak di atas bernilai 0 km.</p><p className="mt-1 text-[10px] font-semibold text-[#547c58]">Perkiraan: {distanceOf({ route_path: { coordinates: spatialCoordinates } }).toFixed(2)} km</p></div> : <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Koordinat LINESTRING [longitude, latitude]</span><textarea name="coordinates" rows={4} required value={coordinatesText} onChange={(event) => changeManualCoordinates(event.target.value)} placeholder="[[106.1,-1.85],[106.11,-1.86]]" className="w-full rounded-xl border border-[#e2e8df] px-3 py-2 font-mono text-xs outline-none focus:border-[#78a27a]" /></label>}
          <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Checkpoint (fasilitas, pilih beberapa)</span><select multiple name="checkpoint_ids" value={checkpointIds} onChange={(event) => setCheckpointIds(Array.from(event.target.selectedOptions, (option) => option.value))} className="min-h-24 w-full rounded-xl border border-[#e2e8df] px-3 py-2 text-sm">{data.facilities.map((facility) => <option key={facility.facility_id} value={facility.facility_id}>{facility.facility_name}</option>)}</select></label>
        </>}
        {spatialKind === "zone" && <>
          <Field className="sm:col-span-2" label="Nama zona" name="zone_name" defaultValue={spatial.zone_name} required maxLength={100} />
          <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Deskripsi</span><textarea name="zone_description" rows={2} defaultValue={spatial.zone_description || ""} maxLength={5000} className="w-full rounded-xl border border-[#e2e8df] px-3 py-2 text-sm outline-none focus:border-[#78a27a]" /></label>
          {spatialInputMode === "easy" ? <div className="sm:col-span-2"><SpatialMapPicker kind="zone" coordinates={spatialCoordinates} onChange={setEasyCoordinates} /><p className="mt-1 text-[10px] text-[#829087]">Klik minimal 3 titik sudut. Poligon ditutup otomatis saat disimpan.</p></div> : <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Koordinat POLYGON [ring [[longitude, latitude], ...]]</span><textarea name="coordinates" rows={5} required value={coordinatesText} onChange={(event) => changeManualCoordinates(event.target.value)} placeholder="[[[106.1,-1.85],[106.11,-1.85],[106.11,-1.86],[106.1,-1.85]]]" className="w-full rounded-xl border border-[#e2e8df] px-3 py-2 font-mono text-xs outline-none focus:border-[#78a27a]" /></label>}
        </>}
        {spatialKind === "facility" && <>
          <Field className="sm:col-span-2" label="Nama pos/fasilitas" name="facility_name" defaultValue={spatial.facility_name} required maxLength={100} />
          <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Jenis lokasi</span><select name="category" defaultValue={facilityCategoryFormValue(spatial.category)} required className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm">{spatial.category && !facilityCategoryOptions.some(([value]) => value === facilityCategoryFormValue(spatial.category)) && <option value={spatial.category}>{spatial.category} (kategori saat ini)</option>}<optgroup label="Layanan POS"><option value="alongpoint">Pos AlongPoint · Penitipan / Peminjaman</option></optgroup><optgroup label="Fasilitas umum">{facilityCategoryOptions.filter(([value]) => value !== "alongpoint").map(([value, label]) => <option value={value} key={value}>{label}</option>)}</optgroup></select></label>
          <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Zona terkait</span><select name="zone_id" defaultValue={spatial.zone_id || ""} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm"><option value="">Tanpa zona</option>{data.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}</select></label>
          <Field className="sm:col-span-2" label="Alamat / keterangan fasilitas" name="address" defaultValue={spatial.address} required maxLength={150} />
          {spatialInputMode === "easy" && <div className="sm:col-span-2"><SpatialMapPicker kind="facility" coordinates={spatialCoordinates} onChange={setEasyCoordinates} /></div>}
          <Field label="Longitude" name="longitude" type="number" step="any" value={spatialCoordinates[0] ?? ""} onChange={(event) => setManualPoint(0, event.target.value)} readOnly={spatialInputMode === "easy"} required />
          <Field label="Latitude" name="latitude" type="number" step="any" value={spatialCoordinates[1] ?? ""} onChange={(event) => setManualPoint(1, event.target.value)} readOnly={spatialInputMode === "easy"} required />
          <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Status operasional</span><select name="is_operational" defaultValue={String(spatial.is_operational ?? 1)} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm"><option value="1">Beroperasi</option><option value="0">Tidak beroperasi</option></select></label>
        </>}
        <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={() => setSpatial(null)}>Batal</Button><Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan data"}</Button></div>
      </form>
    </Modal>}
    {plan && <Modal title={plan.plan_id ? "Atur paket langganan" : "Tambah paket langganan"} onClose={() => setPlan(null)}><form onSubmit={savePlan} className="grid gap-3 sm:grid-cols-2"><Field className="sm:col-span-2" label="Nama paket" name="name" defaultValue={plan.name} required /><Field label="Harga (Rp)" name="price_idr" type="number" min="0" defaultValue={plan.price_idr} required /><Field label="Durasi (hari)" name="duration_days" type="number" min="1" defaultValue={plan.duration_days} required /><Field label="Free trial (hari)" name="trial_days" type="number" min="3" max="5" defaultValue={plan.trial_days} required /><div><span className="mb-1.5 block text-xs font-bold text-[#526157]">Kuota penitipan gratis VIP</span><p className="rounded-xl border border-[#e2e8df] bg-[#f7f9f5] px-3 py-3 text-sm text-[#526157]">6 kali per masa langganan</p><input type="hidden" name="free_storage_quota" value={VIP_FREE_STORAGE_QUOTA} /></div><Field label="Diskon perlengkapan (%)" name="equipment_discount_pct" type="number" min="0" max="100" step="0.01" defaultValue={plan.equipment_discount_pct} required /><label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Mode iklan</span><select name="ad_mode" defaultValue={plan.ad_mode} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm"><option value="banner_only">Banner saja</option><option value="standard">Standar</option></select></label><label className="flex items-center gap-2 self-end pb-3 text-xs font-bold text-[#526157]"><input type="hidden" name="is_active" value="0" /><input type="checkbox" name="is_active" value="1" defaultChecked={Boolean(plan.is_active)} />Paket aktif</label><div className="flex justify-end gap-2 sm:col-span-2"><Button variant="secondary" onClick={() => setPlan(null)}>Batal</Button><Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan paket"}</Button></div></form></Modal>}
    {item && <Modal title={item.pos_item_id ? "Atur barang pinjaman" : "Tambah barang pinjaman"} onClose={() => { setItem(null); setItemImageFile(null); }}>
      <form onSubmit={saveItem} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="item_type" value="equipment" />
        <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Pos AlongPoint</span><select name="facility_id" value={item.facility_id || ""} onChange={(event) => setItem((current) => ({ ...current, facility_id: event.target.value }))} required disabled={!formFacilities.length} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm">{formFacilities.map((facility) => <option value={facility.facility_id} key={facility.facility_id}>{facility.facility_name}</option>)}</select>{!formFacilities.length && <span className="mt-1 block text-[10px] text-[#a46b55]">Tambahkan Pos AlongPoint terlebih dahulu.</span>}</label>
        <Field label="Nama item" name="name" defaultValue={item.name} required />
        <Field label="Harga jual (Rp)" name="price_idr" type="number" min="0" step="1" defaultValue={item.price_idr} required />
        <Field label="Harga modal (Rp)" name="cost_price_idr" type="number" min="0" step="1" defaultValue={item.cost_price_idr} required />
        <Field label="Stok (kosong = 0)" name="stock_qty" type="number" min="0" step="1" placeholder="0" defaultValue={item.stock_qty ?? 0} />
        <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Foto barang (opsional)</span><input name="image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setItemImageFile(event.target.files?.[0] || null)} className="box-border w-full rounded-xl border border-[#e2e8df] bg-white px-3 py-2.5 text-sm text-[#526157] file:mr-3 file:rounded-lg file:border-0 file:bg-[#eaf3e8] file:px-3 file:py-2 file:text-xs file:font-bold file:text-[#356b45]" /><span className="mt-1 block text-[10px] text-[#89948b]">JPG, PNG, atau WebP · maksimal 5 MB. Kosongkan jika tanpa foto.</span>{itemImagePreview && <img src={itemImagePreview} alt={`Pratinjau foto ${item.name || "barang"}`} className="mt-2 h-28 w-28 rounded-xl border border-[#e8ece5] object-cover" />}</label>
        <label className="flex items-center gap-2 pb-2 text-xs font-bold text-[#526157]"><input type="hidden" name="allow_point_redeem" value="0" /><input type="checkbox" name="allow_point_redeem" value="1" defaultChecked={Number(item.allow_point_redeem) === 1} />Izinkan tukar poin</label>
        <label className="flex items-center gap-2 pb-2 text-xs font-bold text-[#526157]"><input type="hidden" name="is_active" value="0" /><input type="checkbox" name="is_active" value="1" defaultChecked={Number(item.is_active) === 1} />Item aktif</label>
        <p className="text-[10px] leading-4 text-[#89948b] sm:col-span-2">Form ini khusus barang yang dapat dipinjam. Daftar boleh tetap kosong dan stok 0 tetap tersimpan; pemesanan barang dinonaktifkan sampai stok tersedia.</p>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={() => { setItem(null); setItemImageFile(null); }}>Batal</Button><Button type="submit" disabled={saving || !formFacilities.length}>{saving ? "Menyimpan..." : "Simpan item"}</Button></div>
      </form>
    </Modal>}
    {ad && <Modal title={ad.ad_id ? "Atur banner iklan" : "Tambah banner iklan"} onClose={() => { if (!saving) { setAd(null); setError(""); } }}>
      {error && <p role="alert" className="mb-3 rounded-xl bg-[#fff0ed] p-3 text-xs text-[#b35043]">{error}</p>}
      <form onSubmit={saveAd} className="grid gap-3 sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Judul banner / promosi" name="ad_title" defaultValue={ad.ad_title} required maxLength={150} />
        <Field label="Jenis iklan (isi sendiri)" name="ad_type" defaultValue={ad.ad_type || ""} placeholder="Contoh: UMKM, Event, Sponsor" required maxLength={80} />
        <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Format media</span><select name="media_type" value={ad.media_type || "image"} onChange={(event) => setAd((current) => ({ ...current, media_type: event.target.value }))} className="w-full rounded-xl border border-[#e2e8df] bg-white px-3 py-3 text-sm"><option value="image">Gambar</option><option value="video">Video</option></select></label>
        <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Deskripsi iklan</span><textarea name="description" rows={4} maxLength={5000} defaultValue={ad.description || ""} placeholder="Ceritakan detail promo, informasi acara, lokasi, periode, atau cara ikut." className="w-full resize-y rounded-xl border border-[#e2e8df] bg-white px-3 py-3 text-sm leading-5 text-[#27382c] outline-none focus:border-[#70a47a] focus:ring-4 focus:ring-[#70a47a17]" /><span className="mt-1 block text-[10px] text-[#89948b]">Maksimal 5.000 karakter. Deskripsi ini tampil saat warga membuka detail iklan.</span></label>
        <Field className="sm:col-span-2" label="URL tujuan (opsional)" name="target_url" type="url" defaultValue={ad.target_url || ""} placeholder="https://contoh.com/promo" maxLength={255} />
        <Field label="Tanggal mulai tayang" name="start_date" type="date" defaultValue={ad.start_date} required />
        <Field label="Tanggal akhir tayang" name="end_date" type="date" defaultValue={ad.end_date} required />
        <div className="sm:col-span-2">
          <span className="mb-2 block text-xs font-bold text-[#526157]">Gambar banner</span>
          <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-[#f3f5f1] p-1">
            {[["url", "Gunakan URL"], ["upload", "Upload gambar"]].map(([mode, label]) => <button key={mode} type="button" aria-pressed={adImageMode === mode} onClick={() => setAdImageMode(mode)} className={`min-h-10 rounded-lg px-3 py-2 text-xs font-bold ${adImageMode === mode ? "bg-white text-[#356a43] shadow-sm" : "text-[#889289]"}`}>{label}</button>)}
          </div>
          {adImageMode === "url" ? <Field label={`URL ${ad.media_type === "video" ? "video" : "gambar"} banner`} name="image_url" type="url" defaultValue={ad.image_url?.startsWith("/uploads/ads/") ? "" : ad.image_url} placeholder={ad.media_type === "video" ? "https://contoh.com/promo.mp4" : "https://contoh.com/banner.jpg"} required maxLength={255} /> : <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Pilih file {ad.media_type === "video" ? "video" : "gambar"}</span><input name="media" type="file" accept={ad.media_type === "video" ? "video/mp4,video/webm" : "image/jpeg,image/png,image/webp"} required={!ad.image_url} onChange={(event) => { const selected = event.target.files?.[0]; if (selected) { setAdMediaPreview(URL.createObjectURL(selected)); setAd((current) => ({ ...current, media_type: selected.type.startsWith("video/") ? "video" : "image" })); } }} className="box-border w-full rounded-xl border border-[#e2e8df] bg-white px-3 py-2.5 text-sm text-[#526157] file:mr-3 file:rounded-lg file:border-0 file:bg-[#eaf3e8] file:px-3 file:py-2 file:text-xs file:font-bold file:text-[#356b45]" /><span className="mt-1 block text-[10px] text-[#89948b]">Gambar JPG/PNG/WebP atau video MP4/WebM · maksimal 30 MB. Jika sedang mengedit, media lama tetap dipakai kecuali memilih file baru.</span></label>}
          {adMediaPreview && <div className="mt-3 overflow-hidden rounded-xl border border-[#e8ece5] bg-[#1d2b21]">{ad.media_type === "video" ? <video src={adMediaPreview} controls playsInline className="max-h-48 w-full object-contain" /> : <img src={adMediaPreview} alt="Pratinjau media banner" className="max-h-48 w-full object-contain" />}</div>}
        </div>
        <div className="sm:col-span-2 rounded-xl bg-[#f6f8f4] p-3 text-[11px] leading-5 text-[#77847a]">Banner aktif otomatis tampil selama rentang tanggal ini pada halaman pengguna gratis.</div>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" disabled={saving} onClick={() => { setAd(null); setError(""); }}>Batal</Button><Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan banner"}</Button></div>
      </form>
    </Modal>}
    {accountModal && <AdminAccountModal key={accountModal.user_id || `new-${accountModal.role}`} account={accountModal} onClose={() => { if (!saving) { setAccountModal(null); setError(""); } }} onSave={saveAccount} saving={saving} error={error} />}
  </div>;
}

function AdminAccountModal({ account, onClose, onSave, saving, error }) {
  const [fullName, setFullName] = useState(account.full_name || "");
  const [username, setUsername] = useState(account.username || (account.user_id ? `${account.role === "ADMIN" ? "admin" : "pelari"}${account.user_id}` : ""));
  const [email, setEmail] = useState(account.email || "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(account.role || "WARGA");
  const [formError, setFormError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    const payload = { fullName, username, email, password };
    if (!account.user_id) payload.role = role;
    setFormError("");
    try { await onSave(payload); }
    catch (reason) { setFormError(reason.message); }
  };
  return <Modal title={account.user_id ? `Kelola akun ${account.role === "ADMIN" ? "Admin" : "Warga"}` : "Tambah akun"} onClose={onClose}>
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      {!account.user_id && <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Jenis akun</span><select value={role} onChange={(event) => setRole(event.target.value)} className="w-full rounded-xl border border-[#e2e8df] px-3 py-3 text-sm"><option value="WARGA">Warga</option><option value="ADMIN">Admin</option></select></label>}
      <Field className="sm:col-span-2" label="Nama lengkap" value={fullName} onChange={(event) => setFullName(event.target.value)} minLength={2} maxLength={100} required />
      <Field label="Username" value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={30} pattern="[A-Za-z0-9_]+" required />
      <Field label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={100} required />
      <Field className="sm:col-span-2" label={account.user_id ? "Kata sandi baru (opsional)" : "Kata sandi (minimal 8 karakter)"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={account.user_id && !password ? undefined : 8} autoComplete="new-password" required={!account.user_id} placeholder={account.user_id ? "Kosongkan jika tidak ingin mengganti" : ""} />
      {(formError || error) && <p role="alert" className="rounded-xl bg-[#fff0ed] px-3 py-2.5 text-xs text-[#b35043] sm:col-span-2">{formError || error}</p>}
      <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Batal</Button><Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : account.user_id ? "Simpan akun" : "Buat akun"} <Check size={14} /></Button></div>
    </form>
  </Modal>;
}

function ProfileEditModal({ user, onClose, onSave }) {
  const [fullName, setFullName] = useState(user.full_name || "");
  const [username, setUsername] = useState(user.username || `${user.role === "ADMIN" ? "admin" : "pelari"}${user.user_id}`);
  const [email, setEmail] = useState(user.email || "");
  const [password, setPassword] = useState("");
  const [photo, setPhoto] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!photo) {
      setPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const formData = new FormData();
    formData.append("fullName", fullName);
    formData.append("username", username);
    formData.append("email", email);
    if (password) formData.append("password", password);
    if (photo) formData.append("profilePhoto", photo);
    try {
      await onSave(formData);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  return <Modal title="Edit profil" onClose={() => { if (!saving) onClose(); }}>
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-center gap-3 rounded-xl bg-[#f7f9f5] p-3">
        <Avatar name={fullName} photoUrl={previewUrl || user.profile_photo_url} />
        <div className="min-w-0 flex-1"><p className="text-sm font-bold text-[#3d4d40]">{fullName || "Profil pengguna"}</p><p className="mt-1 text-[10px] text-[#89948b]">Foto JPG, PNG, atau WebP · maksimal 3 MB</p></div>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-bold text-[#4c7851] shadow-sm"><ImagePlus size={14} />Pilih foto<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => setPhoto(event.target.files?.[0] || null)} /></label>
      </div>
      <Field label="Nama lengkap" value={fullName} onChange={(event) => setFullName(event.target.value)} minLength={2} maxLength={100} autoComplete="name" required />
      <Field label="Username" value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={30} pattern="[A-Za-z0-9_]+" autoComplete="username" required />
      <Field label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={100} autoComplete="email" required />
      <Field label="Kata sandi baru (opsional)" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} autoComplete="new-password" placeholder="Kosongkan jika tidak ingin mengganti" />
      {error && <p role="alert" className="rounded-xl bg-[#fff0ed] px-3 py-2.5 text-xs text-[#b35043]">{error}</p>}
      <div className="flex justify-end gap-2"><Button variant="secondary" disabled={saving} onClick={onClose}>Batal</Button><Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan profil"} <Check size={14} /></Button></div>
    </form>
  </Modal>;
}

function Modal({ title, children, onClose }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#16231a85] p-3 sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="box-border max-h-[90vh] w-full min-w-0 max-w-[570px] overflow-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5 md:p-6"><div className="mb-5 flex min-w-0 flex-wrap items-start justify-between gap-2"><h3 className="font-display min-w-0 flex-1 break-words text-lg font-extrabold text-[#344438]">{title}</h3><button onClick={onClose} className="shrink-0 rounded-lg p-2 text-[#77847a] hover:bg-[#f4f6f2]" aria-label="Tutup"><X size={17} /></button></div>{children}</div></div>;
}

function PosVerificationPanel({ token, notify }) {
  const verificationUrl = new URLSearchParams(window.location.search);
  const verificationCode = verificationUrl.get("code") || "";
  const verificationAction = verificationUrl.get("action") || (/^[A-Z0-9]{4}$/i.test(verificationCode) ? "pickup" : "deposit");
  const verificationBooking = verificationUrl.get("booking") || "";
  const verificationPanelRef = useRef(null);
  const bookingInputRef = useRef(null);
  const pickupInputRef = useRef(null);
  const [qrCode, setQrCode] = useState(() => verificationAction === "pickup" ? verificationBooking : verificationCode);
  const [pickupCode, setPickupCode] = useState(() => verificationAction === "pickup" ? verificationCode : "");
  const [activeTab, setActiveTab] = useState(() => verificationAction === "pickup" ? "pickup" : "deposit");
  const [depositedItems, setDepositedItems] = useState("");
  const [preview, setPreview] = useState(null);
  const [completedBooking, setCompletedBooking] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const stopCamera = useCallback(() => {
    setCameraActive(false);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);
  const lookupBooking = useCallback(async (value, bookingQr = "") => {
    const parsed = parseVerificationInput(value);
    const code = parsed.code;
    if (!code) {
      setError("Masukkan atau pindai kode QR booking.");
      return;
    }
    if (parsed.action === "pickup" || /^[A-Z0-9]{4}$/i.test(code)) setPickupCode(code.toUpperCase());
    setBusy(true); setError(""); setPreview(null); setCompletedBooking(null); setDepositedItems("");
    try {
      const result = await request("/attendant/scan", { method: "POST", body: JSON.stringify({ qrCode: code, bookingQr: bookingQr || parsed.bookingCode }) }, token);
      setPreview(result.booking);
      setDepositedItems(result.booking.deposited_items || "");
      setActiveTab(result.booking.status === "booked" ? "deposit" : "pickup");
    } catch (reason) { setError(reason.message); } finally { setBusy(false); }
  }, [token]);
  useEffect(() => {
    if (window.location.pathname.replace(/\/+$/, "") !== "/verifikasi-pos") return;
    if (!verificationCode) return;
    const bookingQr = verificationBooking;
    if (verificationAction === "pickup") {
      setQrCode(bookingQr);
      setPickupCode(verificationCode.toUpperCase());
      lookupBooking(verificationCode, bookingQr);
    } else {
      setQrCode(verificationCode);
      lookupBooking(verificationCode, bookingQr);
    }
    const frame = window.requestAnimationFrame(() => {
      verificationPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      (verificationAction === "pickup" ? pickupInputRef.current : bookingInputRef.current)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [lookupBooking, verificationAction, verificationCode, verificationBooking]);
  useEffect(() => {
    if (!verificationCode) return undefined;
    const frame = window.requestAnimationFrame(() => {
      verificationPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      (activeTab === "pickup" ? pickupInputRef.current : bookingInputRef.current)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, verificationCode]);
  const scan = async (event) => {
    event.preventDefault();
    stopCamera();
    const parsed = parseVerificationInput(qrCode);
    const code = parsed.code;
    setQrCode(parsed.bookingCode || code);
    if (parsed.action === "pickup" || /^[A-Z0-9]{4}$/i.test(code)) setPickupCode(code.toUpperCase());
    await lookupBooking(code, parsed.bookingCode);
  };
  const startCamera = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Browser ini tidak menyediakan akses kamera. Tempel kode QR pada kolom input.");
      return;
    }
    if (typeof window.BarcodeDetector !== "function") {
      setError("Pemindaian QR kamera belum didukung browser ini. Gunakan kolom input/paste kode.");
      return;
    }
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      setCameraActive(true);
    } catch (reason) {
      stopCamera();
      setError(reason.name === "NotAllowedError"
        ? "Izin kamera ditolak. Izinkan kamera atau tempel kode QR secara manual."
        : `Kamera tidak dapat dibuka: ${reason.message || "periksa izin dan koneksi kamera."}`);
    }
  };
  useEffect(() => {
    if (!cameraActive) return undefined;
    const video = videoRef.current;
    const Detector = window.BarcodeDetector;
    if (!video || typeof Detector !== "function" || !streamRef.current) {
      setError("Pemindai kamera tidak tersedia. Tempel kode QR pada kolom input.");
      stopCamera();
      return undefined;
    }

    let stopped = false;
    let timerId;
    let detector;
    try {
      detector = new Detector({ formats: ["qr_code"] });
    } catch (reason) {
      setError(`Pemindai QR tidak dapat diinisialisasi: ${reason.message || "gunakan input/paste kode."}`);
      stopCamera();
      return undefined;
    }
    video.srcObject = streamRef.current;
    const detectNext = async () => {
      if (stopped) return;
      if (video.readyState >= 2) {
        try {
          const codes = await detector.detect(video);
          const value = codes.find((code) => code.rawValue)?.rawValue;
          if (value) {
            const parsed = parseVerificationInput(value);
            setQrCode(parsed.bookingCode || parsed.code);
            if (parsed.action === "pickup" || /^[A-Z0-9]{4}$/i.test(parsed.code)) setPickupCode(parsed.code.toUpperCase());
            stopCamera();
            lookupBooking(parsed.code, parsed.bookingCode);
            return;
          }
        } catch (reason) {
          setError(`QR tidak dapat dibaca dari kamera: ${reason.message || "coba lagi atau tempel kodenya."}`);
          stopCamera();
          return;
        }
      }
      timerId = window.setTimeout(detectNext, 250);
    };
    video.play().then(detectNext).catch((reason) => {
      setError(`Pratinjau kamera gagal dimulai: ${reason.message || "periksa izin kamera."}`);
      stopCamera();
    });
    return () => {
      stopped = true;
      window.clearTimeout(timerId);
    };
  }, [cameraActive, lookupBooking, stopCamera]);
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);
  const confirmDeposit = async () => {
    if (!preview?.qr_code) return;
    if (!depositedItems.trim()) return setError("Catatan barang yang dititipkan wajib diisi.");
    setBusy(true); setError("");
    try {
      const result = await request("/attendant/confirm", { method: "POST", body: JSON.stringify({ qrCode: preview.qr_code, depositedItems }) }, token);
      setPreview(result.booking);
      setDepositedItems(result.booking.deposited_items || depositedItems.trim());
      setQrCode("");
      setActiveTab("pickup");
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      window.dispatchEvent(new Event("alongjogging:pos-history-refresh"));
      notify("Penitipan dikonfirmasi. Kode Penitipan dan Kode Pengambilan diterbitkan.");
    } catch (reason) { setError(reason.message); } finally { setBusy(false); }
  };
  const complete = async (event) => {
    event.preventDefault();
    if (preview?.status !== "checked_in") return setError("Booking harus berstatus sudah dititipkan sebelum pengambilan dikonfirmasi.");
    if (!pickupCode.trim()) return setError("Masukkan atau pindai QR Kode Pengambilan.");
    setBusy(true); setError(""); setCompletedBooking(null);
    try {
      const result = await request("/attendant/complete", { method: "POST", body: JSON.stringify({ pickupCode, bookingQr: preview.qr_code }) }, token);
      setCompletedBooking(result.booking);
      setPreview(result.booking);
      setPickupCode("");
      window.dispatchEvent(new Event("alongjogging:notifications-refresh"));
      window.dispatchEvent(new Event("alongjogging:pos-history-refresh"));
      notify("Kode Pengambilan valid. Pengambilan barang selesai.");
    } catch (reason) { setError(reason.message); } finally { setBusy(false); }
  };
  const statusLabels = { booked: "Menunggu penitipan", checked_in: "Sedang Dititipkan", completed: "Sudah Diambil", cancelled: "Dibatalkan", expired: "Kedaluwarsa" };
  const formatDate = (value) => value ? new Date(String(value).replace(" ", "T")).toLocaleString("id-ID") : "—";
  const renderCodes = (booking) => <div className="mt-4 grid gap-3 sm:grid-cols-2">{[
    ["Kode Penitipan", booking.storage_code],
    ["Kode Pengambilan", booking.pickup_code],
  ].filter(([, value]) => value).map(([label, value]) => <div key={label} className="rounded-xl border border-[#dfe8dc] bg-[#f7faf5] p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-[#77847a]">{label}</p><p className="mt-1 break-all font-mono text-sm font-extrabold text-[#3d6845]">{value}</p><div className="mt-2"><CopyCodeButton code={value} notify={notify} label={`Salin ${label.toLowerCase()}`} /></div></div>)}{booking.status === "checked_in" && booking.pickup_code && <PickupQRCodeCard code={booking.pickup_code} bookingCode={booking.qr_code} size={160} />}</div>;
  const activeInputRef = activeTab === "pickup" ? pickupInputRef : bookingInputRef;
  return <div ref={verificationPanelRef} className="scroll-mt-24 space-y-5">
    <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#e8ece5] bg-white p-2" role="tablist" aria-label="Menu verifikasi pos">
      {[["deposit", "Konfirmasi Penitipan"], ["pickup", "Konfirmasi Pengambilan"]].map(([tab, label]) => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} onClick={() => setActiveTab(tab)} className={`min-h-11 rounded-xl px-2 py-2.5 text-center text-xs font-extrabold transition sm:px-4 sm:text-sm ${activeTab === tab ? "bg-[#326b45] text-white shadow-sm" : "text-[#718075] hover:bg-[#f5f8f3]"}`}>{label}</button>)}
    </div>
    <Panel><div className="flex items-start gap-3"><div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${activeTab === "deposit" ? "bg-[#edf5eb] text-[#53835a]" : "bg-[#fff3e5] text-[#b37c34]"}`}>{activeTab === "deposit" ? <QrCode size={21} /> : <TicketCheck size={21} />}</div><div className="min-w-0 flex-1"><h3 className="font-display text-base font-extrabold text-[#354639]">{activeTab === "deposit" ? "Pindai QR penitipan" : "Pindai QR pengambilan"}</h3><p className="mt-1 text-xs leading-5 text-[#879188]">{activeTab === "deposit" ? "Periksa ringkasan booking sebelum menerima barang dan mencatat daftar titipan." : "Pindai QR atau masukkan Kode Pengambilan 4 karakter untuk mencocokkan barang."}</p></div></div><form onSubmit={scan} className="mt-4 space-y-3"><Field inputRef={activeInputRef} label={activeTab === "deposit" ? "Kode booking / struk" : "Kode pengambilan / QR booking"} placeholder={activeTab === "deposit" ? "AJ-... atau ST-..." : "A7K9 atau tempel URL QR"} value={qrCode} onChange={(event) => setQrCode(event.target.value)} required /><div className="grid gap-2 sm:grid-cols-2"><Button type="submit" disabled={busy} className="min-h-11 w-full">{busy ? "Memeriksa..." : "Periksa kode"} <Search size={14} /></Button><Button type="button" disabled={busy || cameraActive} variant="secondary" className="min-h-11 w-full" onClick={startCamera}><QrCode size={14} />Pindai dengan kamera</Button></div></form>{cameraActive && <div className="mt-4 rounded-xl border border-[#e5ebe2] bg-[#f7f9f5] p-3"><video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full rounded-lg bg-black object-cover" /><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-[#708073]">Arahkan kamera ke QR booking atau pengambilan.</span><Button type="button" variant="soft" onClick={stopCamera}>Tutup kamera</Button></div></div>}<p className="mt-3 text-[10px] leading-4 text-[#89948b]">Browser yang mendukung kamera akan memindai QR; input/paste tetap tersedia bila kamera tidak aktif.</p></Panel>
    {error && <p role="alert" className="rounded-xl bg-[#fff0ed] p-3 text-sm text-[#ae5144]">{error}</p>}
    {preview && <Panel><div className="flex flex-wrap items-start justify-between gap-3"><div><Badge tone="dark"><QrCode size={11} /> RINGKASAN BOOKING</Badge><h3 className="font-display mt-2 text-lg font-extrabold text-[#354639]">{preview.item_name}</h3><p className="mt-1 text-xs text-[#879188]">{preview.facility_name} · {preview.item_type === "storage" ? "Layanan penitipan" : "Barang pinjaman"}</p></div><Badge tone={preview.status === "booked" ? "gold" : preview.status === "checked_in" ? "green" : "gray"}>{statusLabels[preview.status] || preview.status}</Badge></div>
      <div className="mt-4 grid min-w-0 gap-3 rounded-xl bg-[#f7f9f5] p-3 text-xs sm:grid-cols-2"><p className="min-w-0 break-words"><strong className="text-[#526157]">Pengguna:</strong> {preview.full_name}</p><p className="min-w-0 break-words"><strong className="text-[#526157]">Pos AlongPoint:</strong> {preview.facility_name}</p><p><strong className="text-[#526157]">Dibuat:</strong> {formatDate(preview.created_at)}</p><p><strong className="text-[#526157]">Batas QR:</strong> {formatDate(preview.expires_at)}</p>{preview.checked_in_at && <p className="font-semibold text-[#526157]"><strong>Jam Nitip:</strong> {formatDate(preview.checked_in_at)}</p>}{preview.completed_at && <p className="font-bold text-[#46764d]"><strong>Jam Ambil:</strong> {formatDate(preview.completed_at)}</p>}</div>
      <div className="mt-4 space-y-2 text-xs"><div className="flex justify-between text-[#718075]"><span>Subtotal</span><span>{currency(preview.original_price_idr)}</span></div>{Number(preview.discount_idr) > 0 && <div className="flex justify-between text-[#4c8056]"><span>Potongan otomatis</span><span>−{currency(preview.discount_idr)}</span></div>}{Number(preview.points_used) > 0 && <div className="flex justify-between text-[#4c8056]"><span>Poin digunakan</span><span>−{currency(preview.points_used)}</span></div>}<div className="flex justify-between border-t border-dashed border-[#dfe6dc] pt-2 font-extrabold text-[#344438]"><span>Total · {String(preview.payment_method || "").toUpperCase()}</span><span>{currency(preview.final_cash_idr)}</span></div></div>
      {activeTab === "deposit" && preview.status === "booked" && Number(preview.can_confirm) === 1 && <div className="mt-4 space-y-3"><label className="block"><span className="mb-1.5 block text-xs font-bold text-[#526157]">Daftar / catatan barang yang dititipkan <span className="text-[#bd5749]">*</span></span><textarea rows={3} maxLength={2000} value={depositedItems} onChange={(event) => setDepositedItems(event.target.value)} placeholder="Contoh: 1 tas ransel, 1 botol minum, kunci motor" required className="w-full rounded-xl border border-[#e2e8df] px-3 py-2.5 text-sm outline-none focus:border-[#78a27a]" /><p className="mt-1 text-[10px] text-[#89948b]">Wajib diisi sebelum barang diterima (maksimal 2.000 karakter).</p></label><div className="flex justify-end"><Button disabled={busy || !depositedItems.trim()} onClick={confirmDeposit}>{busy ? "Memproses..." : "Konfirmasi Penitipan"} <CheckCircle2 size={14} /></Button></div></div>}
      {activeTab === "deposit" && preview.status === "booked" && Number(preview.can_confirm) !== 1 && <p className="mt-4 rounded-lg bg-[#fff4ed] p-3 text-xs text-[#9b5b43]">QR ini sudah melewati batas berlaku dan tidak dapat dikonfirmasi.</p>}
      {activeTab === "pickup" && preview.status === "booked" && <p className="mt-4 rounded-lg bg-[#fff4ed] p-3 text-xs text-[#9b5b43]">Konfirmasi penitipan dan catat barang terlebih dahulu sebelum proses pengambilan.</p>}
      {["checked_in", "completed"].includes(preview.status) && preview.deposited_items && <p className="mt-4 whitespace-pre-wrap break-words rounded-xl border border-[#e5ebe2] bg-[#f7faf5] p-3 text-xs text-[#56665a]"><strong>Daftar barang yang dititipkan:</strong><br />{preview.deposited_items}</p>}
      {activeTab === "pickup" && preview.status === "checked_in" && <form onSubmit={complete} className="mt-4 space-y-3"><Field label="Kode Pengambilan (4 karakter)" placeholder="A7K9" value={pickupCode} onChange={(event) => setPickupCode(event.target.value.toUpperCase())} required /><div className="flex justify-end"><Button type="submit" disabled={busy || !pickupCode.trim()} variant="secondary">{busy ? "Memverifikasi..." : "Konfirmasi Pengambilan Barang"} <CheckCircle2 size={14} /></Button></div></form>}
      {preview.status === "completed" && <p className="mt-4 rounded-xl bg-[#e9f3e7] p-3 text-sm font-extrabold text-[#46764d]"><CheckCircle2 size={16} className="mr-1 inline" />Sudah Diambil</p>}
      {["checked_in", "completed"].includes(preview.status) ? renderCodes(preview) : null}
    </Panel>}
    {completedBooking && <Panel className="border border-[#dce9d9] bg-[#f7faf5]"><div className="flex min-w-0 flex-wrap items-center gap-2"><CheckCircle2 size={18} className="shrink-0 text-[#4d8052]" /><Badge tone="green">Sudah Diambil</Badge><p className="min-w-0 break-words text-sm font-extrabold text-[#3e6644]">{completedBooking.item_name}</p></div><p className="mt-2 break-words text-xs text-[#77847a]">{completedBooking.full_name} · {completedBooking.facility_name}</p><p className="mt-1 text-xs font-semibold text-[#46764d]">Waktu pengambilan: {formatDate(completedBooking.completed_at)}</p>{renderCodes(completedBooking)}</Panel>}
  </div>;
}

function AttendantPage() {
  return <div className="mx-auto max-w-[900px] space-y-5"><div><Badge tone="dark"><TicketCheck size={12} /> PETUGAS POS</Badge><h2 className="font-display mt-2 text-2xl font-extrabold text-[#2d4032]">Panel petugas</h2><p className="mt-1 text-sm text-[#859087]">Gunakan menu Verifikasi QR Pos untuk menerima penitipan dan memverifikasi pengambilan barang.</p></div><Panel className="bg-[#f8faf6]"><h3 className="font-display text-sm font-extrabold text-[#48564a]">Alur operasional</h3><div className="mt-3 grid gap-3 sm:grid-cols-3">{[["01", "Periksa QR", "Pastikan pengguna, layanan, tagihan, dan masa berlaku."], ["02", "Catat barang", "Isi daftar barang sebelum konfirmasi penitipan."], ["03", "Verifikasi pengambilan", "Cocokkan barang dan gunakan Kode Pengambilan."]].map(([num, title, detail]) => <div key={num} className="flex gap-3 rounded-xl bg-white p-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#edf4eb] text-[10px] font-extrabold text-[#54815a]">{num}</span><div><p className="text-xs font-bold text-[#506052]">{title}</p><p className="mt-1 text-[10px] leading-4 text-[#8a958c]">{detail}</p></div></div>)}</div><Button className="mt-4" onClick={() => window.location.assign("/verifikasi-pos")}><QrCode size={14} />Buka Verifikasi QR Pos</Button></Panel></div>;
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("alongjogging-token"));
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem("alongjogging-token")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    request("/auth/me", {}, token).then((result) => setUser(result.user)).catch(() => {
      localStorage.removeItem("alongjogging-token"); setToken(null); setUser(null);
    }).finally(() => setLoading(false));
  }, [token]);

  const login = async ({ portal, registering, fullName, email, password }) => {
    setBusy(true); setError("");
    try {
      const result = await request(registering ? "/auth/register" : "/auth/login", { method: "POST", body: JSON.stringify(registering ? { fullName, email, password } : { email, password, portal }) });
      localStorage.setItem("alongjogging-token", result.token);
      setToken(result.token); setUser(result.user);
    } catch (reason) { setError(reason.message); } finally { setBusy(false); }
  };
  const logout = () => { localStorage.removeItem("alongjogging-token"); setToken(null); setUser(null); };
  if (loading) return <div className="grid min-h-screen place-items-center bg-[#f5f7f2] text-sm font-semibold text-[#65836a]"><div className="flex items-center gap-3"><div className="h-5 w-5 animate-spin rounded-full border-2 border-[#b7cbb4] border-t-[#4b8052]" />Memuat sesi...</div></div>;
  if (!token || !user) return <Login onLogin={login} busy={busy} error={error} clearError={() => setError("")} />;
  return <Dashboard key={user.user_id} user={user} token={token} onLogout={logout} />;
}
