import { useEffect, useState } from "react";

const API = "https://api.itez.uz";
const MODES = ["Boxes","Rocket","PvP","Upgrade","Mines","Spins","Plinko","Dice","Crafts"];

type Wallet = { currency: string; balance_nano: string };
type User = { first_name: string; username?: string; avatar_url?: string; level: number; ref_code: string };

export default function App() {
  const [phase, setPhase] = useState<"splash"|"loading"|"ready"|"error">("splash");
  const [user, setUser] = useState<User|null>(null);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    const tg = (window as any).Telegram?.WebApp;
    tg?.ready(); tg?.expand();
    const t = setTimeout(async () => {
      setPhase("loading");
      try {
        const initData = tg?.initData ?? "";
        if (!initData) { setErr("Open from Telegram bot"); setPhase("error"); return; }
        const r = await fetch(API + "/auth/telegram", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ initData })
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data?.error?.code ?? "AUTH_FAILED");
        localStorage.setItem("sg_token", data.token);
        setUser(data.user); setWallets(data.wallets); setPhase("ready");
      } catch (e:any) { setErr(e.message); setPhase("error"); }
    }, 1800);
    return () => clearTimeout(t);
  }, []);

  const gram = wallets.find(w => w.currency === "GRAM");
  const balance = gram ? (Number(gram.balance_nano) / 1e9).toFixed(2) : "0.00";

  if (phase === "splash") return (
    <div className="splash"><div className="box"><span>7</span></div><h1>SEVEN GIFTS</h1></div>
  );
  if (phase === "loading") return <div className="splash"><div className="box pulse"><span>7</span></div></div>;
  if (phase === "error") return <div className="splash"><h1>SEVEN GIFTS</h1><p className="err">{err}</p></div>;

  return (
    <div className="app">
      <header>
        <div className="profile">
          {user?.avatar_url ? <img src={user.avatar_url}/> : <div className="ava">7</div>}
          <div><b>{user?.first_name}</b><small>Level {user?.level}</small></div>
        </div>
        <div className="balance">◆ {balance} <button>+</button></div>
      </header>
      <section className="hero"><h2>Open. Win. Withdraw gifts.</h2><p>Ref: {user?.ref_code}</p></section>
      <section className="grid">
        {MODES.map(m => <button key={m} className="mode"><span className="seven">7</span>{m}</button>)}
      </section>
      <nav><button>Home</button><button>Inventory</button><button>Friends</button><button>Profile</button></nav>
    </div>
  );
}
