"use client";
import { useEffect, useRef, useState } from "react";
import mqtt from "mqtt";

const BROKER = "wss://broker.hivemq.com:8884/mqtt";
const TOPIC = "capstone/tong-sampah/ilhum/+"; // + = semua tong
const OFFLINE_MS = 15000; // ESP kirim tiap 3 detik
const STATUS = {
  aman: { label: "Aman", warna: "#16a34a", isi: 30 },
  warning: { label: "Hampir Penuh", warna: "#f59e0b", isi: 75 },
  penuh: { label: "Penuh", warna: "#dc2626", isi: 100 },
};
const TANPA_STATUS = { label: "-", warna: "#94a3b8", isi: 0 };

export default function Home() {
  const [tong, setTong] = useState({});
  const [broker, setBroker] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const c = mqtt.connect(BROKER);
    c.on("connect", () => { setBroker(true); c.subscribe(TOPIC); });
    c.on("close", () => setBroker(false));
    c.on("message", (topic, msg) => {
      try {
        const d = JSON.parse(msg.toString());
        const id = topic.split("/").pop();
        setTong((t) => {
          // GPS ilang sinyal: pakai posisi terakhir
          const peta = d.lat != null ? [d.lat, d.lng] : t[id]?.peta;
          return { ...t, [id]: { ...d, peta, waktu: Date.now() } };
        });
      } catch {} // payload ngaco dari orang lain di broker publik, abaikan
    });
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => { c.end(); clearInterval(i); };
  }, []);

  const list = Object.entries(tong).sort(([a], [b]) => a.localeCompare(b));
  const hitung = (s) => list.filter(([, d]) => d.status === s).length;
  const penuh = list.filter(([, d]) => d.status === "penuh").map(([id]) => id);

  return (
    <main>
      <header className="header">
        <div>
          <h1>Monitoring Tong Sampah</h1>
          <p className="muted">Pantau kapasitas dan lokasi tong secara realtime</p>
        </div>
        <span className={`pill ${broker ? "on" : ""}`}>
          <span className="dot" /> {broker ? "Terhubung" : "Menghubungkan..."}
        </span>
      </header>

      {penuh.length > 0 && (
        <div className="alert" role="alert">
          {penuh.join(", ")} penuh, segera diangkut.
        </div>
      )}

      <section className="stats">
        <Stat label="Total Tong" nilai={list.length} warna="#0f172a" />
        <Stat label="Aman" nilai={hitung("aman")} warna={STATUS.aman.warna} />
        <Stat label="Hampir Penuh" nilai={hitung("warning")} warna={STATUS.warning.warna} />
        <Stat label="Penuh" nilai={hitung("penuh")} warna={STATUS.penuh.warna} />
      </section>

      {!list.length && <div className="card kosong">Nunggu data dari tong...</div>}

      {list.map(([id, d]) => {
        const s = STATUS[d.status] ?? TANPA_STATUS;
        const offline = now - d.waktu > OFFLINE_MS;
        return (
          <article className="card" key={id}>
            <div className="card-head">
              <h2>{id}</h2>
              <span className={`pill ${offline ? "" : "on"}`}>
                <span className="dot" /> {offline ? "Offline" : "Live"} · {Math.round((now - d.waktu) / 1000)} dtk lalu
              </span>
            </div>

            <div className="body">
              <div className="bin" role="img" aria-label={`Status ${s.label}`}>
                <div className="lid" />
                <div className="can">
                  <div className="fill" style={{ height: `${s.isi}%`, background: s.warna }} />
                </div>
              </div>

              <div className="info">
                <span className="status" style={{ background: s.warna }}>{s.label}</span>
                <div className="jarak">
                  {d.jarak}<small> cm</small>
                </div>
                <p className="muted">Jarak sampah ke sensor</p>
                <ul className="legend">
                  <li><i style={{ background: STATUS.aman.warna }} /> &gt; 7 cm Aman</li>
                  <li><i style={{ background: STATUS.warning.warna }} /> ≤ 7 cm Hampir Penuh</li>
                  <li><i style={{ background: STATUS.penuh.warna }} /> ≤ 5 cm Penuh</li>
                </ul>
              </div>
            </div>

            <div className="lokasi">
              <div className="lokasi-head">
                <strong>Lokasi</strong>
                <span className="muted">{d.sat ?? 0} satelit</span>
              </div>
              {d.peta ? (
                <>
                  <Peta lat={d.peta[0]} lng={d.peta[1]} warna={s.warna} penuh={d.status === "penuh"} />
                  <div className="lokasi-foot">
                    <span className="muted">{d.peta[0].toFixed(6)}, {d.peta[1].toFixed(6)}</span>
                    <a href={`https://maps.google.com/?q=${d.peta[0]},${d.peta[1]}`} target="_blank" rel="noreferrer">
                      Buka di Google Maps
                    </a>
                  </div>
                </>
              ) : (
                <p className="muted">GPS lagi nyari sinyal. Taruh dekat jendela atau di luar ruangan.</p>
              )}
            </div>
          </article>
        );
      })}
    </main>
  );
}

function Stat({ label, nilai, warna }) {
  return (
    <div className="stat">
      <span className="muted">{label}</span>
      <strong style={{ color: warna }}>{nilai}</strong>
    </div>
  );
}

// Leaflet cuma jalan di browser, jadi di-import dinamis
function Peta({ lat, lng, warna, penuh }) {
  const el = useRef(null);
  const peta = useRef(null);
  const pin = useRef(null);
  const L = useRef(null);
  const ikon = () => L.current.divIcon({ className: `pin${penuh ? " pin-penuh" : ""}`, html: `<span style="background:${warna}"></span>`, iconSize: [22, 22] });

  useEffect(() => {
    let batal = false;
    import("leaflet").then((mod) => {
      if (batal) return;
      L.current = mod;
      peta.current = mod.map(el.current, { scrollWheelZoom: false }).setView([lat, lng], 17);
      mod.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap",
      }).addTo(peta.current);
      pin.current = mod.marker([lat, lng], { icon: ikon() }).addTo(peta.current);
    });
    return () => { batal = true; peta.current?.remove(); peta.current = null; pin.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    pin.current?.setLatLng([lat, lng]).setIcon(ikon());
  }, [lat, lng, warna, penuh]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="peta" />;
}
