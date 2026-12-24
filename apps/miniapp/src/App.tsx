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
  const [view, setView] = useState<"home"|"boxes"|"inventory"|"topup"|"friends"|"dice"|"mines"|"upgrade"|"plinko"|"spins"|"crafts"|"rocket"|"pvp"|"leaderboard"|"profile">("home");
  const [cases, setCases] = useState<any[]>([]);
  const [inv, setInv] = useState<any[]>([]);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [tonInfo, setTonInfo] = useState<any>(null);
  const [ref, setRef] = useState<any>(null);
  const [bet, setBet] = useState(1);
  const [diceRes, setDiceRes] = useState<any>(null);
  const [mineCount, setMineCount] = useState(3);
  const [mines, setMines] = useState<any>(null);
  const [plBet, setPlBet] = useState(1);
  const [plRisk, setPlRisk] = useState("med");
  const [plRes, setPlRes] = useState<any>(null);
  const [plStep, setPlStep] = useState(-1);
  const [spBet, setSpBet] = useState(1);
  const [spFree, setSpFree] = useState(false);
  const [spAvail, setSpAvail] = useState(false);
  const [spRes, setSpRes] = useState<any>(null);
  const [spRot, setSpRot] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [crSel, setCrSel] = useState<any[]>([]);
  const [crMode, setCrMode] = useState("normal");
  const [crRes, setCrRes] = useState<any>(null);
  const [crStrip, setCrStrip] = useState<number[]>([]);
  const [crOff, setCrOff] = useState(0);
  const [gifts, setGifts] = useState<any[]>([]);
  const [upSrc, setUpSrc] = useState<any>(null);
  const [upTgt, setUpTgt] = useState<any>(null);
  const [upRes, setUpRes] = useState<any>(null);
  const [rk, setRk] = useState<any>(null);
  const [rkBet, setRkBet] = useState(1);
  const [rkMsg, setRkMsg] = useState("");
  const [pv, setPv] = useState<any>(null);
  const [pvBet, setPvBet] = useState(1);
  const [pvMsg, setPvMsg] = useState("");
  const [lb, setLb] = useState<any>(null);
  const [prof, setProf] = useState<any>(null);
  const [bonus, setBonus] = useState<any>(null);
  const [bonusMsg, setBonusMsg] = useState("");
  const token = () => localStorage.getItem("sg_token") ?? "";
  async function rkState(){
    const r=await fetch(API+"/games/rocket/state",{headers:{Authorization:"Bearer "+token()}});
    if(r.ok) setRk(await r.json());
  }
  useEffect(()=>{
    if(view!=="rocket") return;
    rkState();
    const t=setInterval(rkState,150);
    return ()=>clearInterval(t);
  },[view]);
  async function rkPlaceBet(){
    setBusy(true); setRkMsg("");
    const r=await fetch(API+"/games/rocket/bet",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify({bet:rkBet})});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ setRkMsg("Error: "+(d?.error?.code??"BET_FAILED")); return; }
    setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
    rkState();
  }
  async function rkCashout(){
    const r=await fetch(API+"/games/rocket/cashout",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},body:"{}"});
    const d=await r.json();
    if(!r.ok){ setRkMsg("Error: "+(d?.error?.code??"TOO_LATE")); return; }
    setRkMsg("🎉 Cashed out "+(Number(d.payout_nano)/1e9).toFixed(2)+" GRAM ("+d.mult.toFixed(2)+"x)");
    setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
    rkState();
  }
  async function loadPvP(){
    const r=await fetch(API+"/games/pvp/duels",{headers:{Authorization:"Bearer "+token()}});
    if(r.ok) setPv(await r.json());
  }
  useEffect(()=>{
    if(view!=="pvp") return;
    loadPvP();
    const t=setInterval(loadPvP,3000);
    return ()=>clearInterval(t);
  },[view]);
  async function pvCall(path:string, body?:any){
    setBusy(true);
    const r=await fetch(API+path,{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify(body??{})});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ setPvMsg("Error: "+(d?.error?.code??"FAILED")); return null; }
    if(d.balance_nano) setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
    loadPvP();
    return d;
  }
  async function pvCreate(){
    const d=await pvCall("/games/pvp/create",{bet:pvBet});
    if(d) setPvMsg("⚔️ Duel created for "+pvBet+" GRAM — waiting for opponent...");
  }
  async function pvJoin(id:number, betNano:string){
    if(!confirm("Join duel for "+(Number(betNano)/1e9)+" GRAM? Winner takes "+(Number(betNano)*2*0.95/1e9)+" GRAM")) return;
    const d=await pvCall("/games/pvp/"+id+"/join");
    if(d) setPvMsg(d.won ? "🎉 You won "+(Number(d.payout_nano)/1e9).toFixed(2)+" GRAM!"
                         : "💀 "+d.winner_name+" won the duel");
  }
  async function pvCancel(id:number){
    const d=await pvCall("/games/pvp/"+id+"/cancel");
    if(d) setPvMsg("Duel cancelled, bet refunded");
  }
  async function loadLb(){
    const r=await fetch(API+"/leaderboard",{headers:{Authorization:"Bearer "+token()}});
    if(r.ok) setLb(await r.json());
    setView("leaderboard");
  }
  async function loadProfile(){
    const r=await fetch(API+"/profile",{headers:{Authorization:"Bearer "+token()}});
    if(r.ok) setProf(await r.json());
    setView("profile");
  }
  async function loadBonus(){
    const r=await fetch(API+"/bonus/status",{headers:{Authorization:"Bearer "+token()}});
    if(r.ok) setBonus(await r.json());
  }
  useEffect(()=>{ if(phase==="ready") loadBonus(); },[phase,view]);
  async function claimBonus(){
    setBusy(true);
    const r=await fetch(API+"/bonus/claim",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},body:"{}"});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ setBonusMsg("Error: "+(d?.error?.code??"FAILED")); loadBonus(); return; }
    setBonusMsg("🎉 +"+(Number(d.reward_nano)/1e9).toFixed(2)+" GRAM! Streak: "+d.streak+" 🔥");
    setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
    loadBonus();
  }
  async function loadCases(){ const r=await fetch(API+"/cases"); const d=await r.json(); setCases(d.cases); setView("boxes"); }
  async function loadInv(){ const r=await fetch(API+"/inventory",{headers:{Authorization:"Bearer "+token()}}); const d=await r.json(); setInv(d.inventory??[]); setView("inventory"); }
  async function openCase(slug:string){ setBusy(true); setResult(null);
    const r=await fetch(API+"/cases/"+slug+"/open",{method:"POST",headers:{Authorization:"Bearer "+token()}});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ setResult({error:d?.error?.code??"ERROR"}); return; }
    setResult(d);
    setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
  }

  async function refreshMe(){
    const r=await fetch(API+"/me",{headers:{Authorization:"Bearer "+token()}});
    const d=await r.json(); if(r.ok){ setUser(d.user); setWallets(d.wallets); }
  }
  async function sellItem(id:number){
    if(!confirm("Sell this gift?")) return;
    setBusy(true);
    const r=await fetch(API+"/inventory/"+id+"/sell",{method:"POST",headers:{Authorization:"Bearer "+token()}});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ alert("Error: "+(d?.error?.code??"SELL_FAILED")); return; }
    setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
    setInv(list=>list.filter(i=>i.id!==id));
    alert("Sold "+d.gift+" for "+(Number(d.sold_nano)/1e9)+" GRAM");
  }

  async function withdrawItem(id:number){
    if(!confirm("Withdraw this gift to your Telegram profile?")) return;
    setBusy(true);
    const r=await fetch(API+"/inventory/"+id+"/withdraw",{method:"POST",headers:{Authorization:"Bearer "+token()}});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ alert("Error: "+(d?.error?.code??"WITHDRAW_FAILED")); return; }
    setInv(list=>list.filter(i=>i.id!==id));
    alert("Withdraw started! The gift will arrive on your profile shortly 🎁");
  }
  async function playDice(pick:string){
    setBusy(true); setDiceRes(null);
    const r=await fetch(API+"/games/dice",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify({bet,pick})});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ setDiceRes({error:d?.error?.code??"ERROR"}); return; }
    setDiceRes(d);
    setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
  }
  async function minesCall(path:string, body?:any){
    setBusy(true);
    const r=await fetch(API+path,{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify(body??{})});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ alert("Error: "+(d?.error?.code??"ERROR")); return null; }
    if(d.balance_nano) setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
    return d;
  }
  async function startMines(){
    const d=await minesCall("/games/mines/start",{bet,mines:mineCount});
    if(d) setMines({opened:[],positions:null,mult:1,cashout:0,over:false,msg:"Pick a tile!"});
  }
  async function revealCell(cell:number){
    const d=await minesCall("/games/mines/reveal",{cell});
    if(!d) return;
    if(d.boom) setMines({opened:d.opened,positions:d.positions,over:true,msg:"💥 Boom! Lost "+bet+" GRAM"});
    else setMines({opened:d.opened,positions:null,mult:d.mult,cashout:Number(d.cashout_nano)/1e9,over:false,
      msg:"💎 "+d.opened.length+" safe · "+d.mult.toFixed(2)+"x"});
  }
  async function cashoutMines(){
    const d=await minesCall("/games/mines/cashout");
    if(!d) return;
    setMines({opened:d.opened,positions:d.positions,over:true,
      msg:"🎉 Cashed out "+(Number(d.payout_nano)/1e9).toFixed(2)+" GRAM ("+d.mult.toFixed(2)+"x)"});
  }
  async function loadUpgrade(){
    const [a,b]=await Promise.all([
      fetch(API+"/inventory",{headers:{Authorization:"Bearer "+token()}}),
      fetch(API+"/gifts")]);
    const di=await a.json(), dg=await b.json();
    setInv(di.inventory??[]); setGifts(dg.gifts??[]);
    setUpSrc(null); setUpTgt(null); setUpRes(null); setView("upgrade");
  }
  async function doUpgrade(){
    if(!upSrc||!upTgt) return;
    if(!confirm("Risk "+upSrc.name+" for "+upTgt.name+"?")) return;
    setBusy(true);
    const r=await fetch(API+"/games/upgrade",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify({inventory_id:upSrc.id,target_gift_id:upTgt.id})});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ setUpRes({error:d?.error?.code??"ERROR"}); return; }
    setUpRes(d); setUpSrc(null);
    const a=await fetch(API+"/inventory",{headers:{Authorization:"Bearer "+token()}});
    const di=await a.json(); setInv(di.inventory??[]);
  }
  async function dropPlinko(){
    setBusy(true); setPlRes(null); setPlStep(-1);
    const r=await fetch(API+"/games/plinko",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify({bet:plBet,risk:plRisk})});
    const d=await r.json();
    if(!r.ok){ setPlRes({error:d?.error?.code??"ERROR"}); setBusy(false); return; }
    setPlRes(d);
    let i=0; setPlStep(0);
    const iv=setInterval(()=>{ i++; setPlStep(i);
      if(i>=9){ clearInterval(iv); setBusy(false);
        setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x)); }
    },280);
  }
  async function loadSpins(){
    const r=await fetch(API+"/games/spins/status",{headers:{Authorization:"Bearer "+token()}});
    const d=await r.json();
    setSpAvail(!!d.free_available); setSpRes(null); setView("spins");
  }
  async function doSpin(){
    setBusy(true); setSpinning(true); setSpRes(null);
    const r=await fetch(API+"/games/spins",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify(spFree?{free:true}:{bet:spBet})});
    const d=await r.json();
    if(!r.ok){ setSpRes({error:d?.error?.code??"ERROR"}); setBusy(false); setSpinning(false); return; }
    const n=d.segments.length, ang=360/n;
    const target=360-(d.segment*ang+ang/2);
    setSpRot(prev=>{ const cur=((prev%360)+360)%360;
      return prev + 5*360 + ((target-cur+360)%360); });
    setTimeout(()=>{ setSpRes(d); setBusy(false); setSpinning(false);
      if(d.free) setSpAvail(false);
      setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
    },3600);
  }
  async function loadCrafts(){
    const r=await fetch(API+"/inventory",{headers:{Authorization:"Bearer "+token()}});
    const d=await r.json();
    setInv(d.inventory??[]); setCrSel([]); setCrRes(null); setCrStrip([]); setView("crafts");
  }
  async function doCraft(){
    if(crSel.length<2) return;
    if(!confirm("Craft "+crSel.length+" gifts in "+crMode+" mode?")) return;
    setBusy(true); setCrRes(null);
    const r=await fetch(API+"/games/crafts",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify({inventory_ids:crSel.map(i=>i.id),mode:crMode})});
    const d=await r.json();
    if(!r.ok){ setCrRes({error:d?.error?.code??"ERROR"}); setBusy(false); return; }
    const cap=crMode==="safe"?2:crMode==="normal"?8:100;
    const strip=Array.from({length:30},()=>Math.max(0.05,Math.random()*cap));
    strip[24]=d.mult;
    setCrStrip(strip); setCrOff(0);
    requestAnimationFrame(()=>requestAnimationFrame(()=>setCrOff(-(24*76-110))));
    setTimeout(async()=>{
      setCrRes(d); setBusy(false); setCrSel([]);
      if(d.balance_nano) setWallets(w=>w.map(x=>x.currency==="GRAM"?{...x,balance_nano:d.balance_nano}:x));
      const a=await fetch(API+"/inventory",{headers:{Authorization:"Bearer "+token()}});
      const di=await a.json(); setInv(di.inventory??[]);
    },3400);
  }
  async function loadRef(){
    const r=await fetch(API+"/referrals",{headers:{Authorization:"Bearer "+token()}});
    const d=await r.json(); if(r.ok) setRef(d); setView("friends");
  }
  async function loadTon(){
    const r=await fetch(API+"/payments/ton/info",{headers:{Authorization:"Bearer "+token()}});
    const d=await r.json(); if(r.ok) setTonInfo(d);
  }
  async function buyStars(stars:number){
    setBusy(true); setResult(null);
    const r=await fetch(API+"/payments/stars/invoice",{method:"POST",
      headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},
      body:JSON.stringify({stars})});
    const d=await r.json(); setBusy(false);
    if(!r.ok){ setResult({error:d?.error?.code??"INVOICE_FAILED"}); return; }
    const tg=(window as any).Telegram?.WebApp;
    tg.openInvoice(d.invoice_url, async (status:string)=>{
      if(status==="paid"){ setResult({paid:d.gram}); await refreshMe(); }
      else if(status!=="cancelled"){ setResult({error:status}); }
    });
  }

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
        <div className="balance">◆ {balance} <button onClick={()=>{setResult(null);setView("topup");loadTon();}}>+</button></div>
      </header>
      {view==="boxes" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        {result && <div className="hero">{result.error ? "Error: "+result.error : "🎁 You won: "+result.gift.name+" ("+(Number(result.gift.floor_price_nano)/1e9)+" GRAM)"}</div>}
        {cases.map(c=><div key={c.id} className="case">
          <b>{c.name}</b><span>{Number(c.price_nano)/1e9} GRAM</span>
          <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
            {[...c.items].sort((a:any,b:any)=>Number(b.floor_price_nano)-Number(a.floor_price_nano)).slice(0,8).map((i:any)=>
              <img key={i.gift_id} src={i.image_url} title={i.name} alt={i.name} style={{width:40,height:40,objectFit:"contain"}}/>)}
            {c.items.length>8 && <small>+{c.items.length-8} more</small>}
          </div>
          <button disabled={busy} onClick={()=>openCase(c.slug)}>{busy?"Opening...":"Open"}</button>
        </div>)}
      </section>}
      {view==="topup" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>Top up with Stars ⭐</h2><p>50 Stars = 1 GRAM</p></div>
        {result?.error && <div className="hero">Error: {result.error}</div>}
        {result?.paid && <div className="hero">✅ +{result.paid} GRAM added!</div>}
        {tonInfo && <div className="case">
          <b>◆ Top up with GRAM</b>
          <small style={{wordBreak:"break-all"}}>{tonInfo.address}</small>
          <button onClick={()=>navigator.clipboard?.writeText(tonInfo.address)}>Copy address</button>
          <small>Memo (required!): <b>{tonInfo.memo}</b></small>
          <button onClick={()=>navigator.clipboard?.writeText(tonInfo.memo)}>Copy memo</button>
          <small>Min {tonInfo.min_gram} GRAM · arrives in ~1 min</small>
        </div>}
        {[50,250,500,1000].map(st=><div key={st} className="case">
          <b>⭐ {st} Stars</b><span>{st/50} GRAM</span>
          <button disabled={busy} onClick={()=>buyStars(st)}>{busy?"...":"Buy"}</button>
        </div>)}
      </section>}
      {view==="inventory" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>Deposit gifts 🎁</h2><p>Send any gift to <b>@SevenGiftsVault</b> on Telegram. It appears here within a minute.</p></div>
        {inv.length===0 && <div className="hero">Inventory is empty</div>}
        <div className="inv-grid">{inv.map(i=><div key={i.id} className={"inv-card r-"+i.rarity}>
          {i.image_url && <img src={i.image_url} alt={i.name}/>}
          <b>{i.name}</b>
          <span>◆ {Number(i.floor_price_nano)/1e9}</span>
          <small>{i.rarity} · {i.source}</small>
          <button disabled={busy} onClick={()=>sellItem(i.id)}>Sell</button>
          {i.can_withdraw && <button className="wd" disabled={busy} onClick={()=>withdrawItem(i.id)}>Withdraw</button>}
        </div>)}</div>
      </section>}
      {view==="friends" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>Invite friends 👥</h2><p>Earn 10% of every top-up they make</p></div>
        {ref && <div className="case">
          <b>Your invite link</b>
          <small style={{wordBreak:"break-all"}}>{ref.link}</small>
          <button onClick={()=>navigator.clipboard?.writeText(ref.link)}>Copy link</button>
          <button onClick={()=>{
            const tg=(window as any).Telegram?.WebApp;
            tg?.openTelegramLink("https://t.me/share/url?url="+encodeURIComponent(ref.link)+"&text="+encodeURIComponent("🎰 Play Seven Gifts with me!"));
          }}>Share</button>
          <span>Friends: {ref.count} · Earned: {Number(ref.earned_nano)/1e9} GRAM</span>
        </div>}
        {ref?.friends?.map((f:any,i:number)=><div key={i} className="case">
          <b>{f.first_name}{f.username?" @"+f.username:""}</b><small>Level {f.level}</small>
        </div>)}
        {ref && ref.count===0 && <div className="hero">No friends yet. Share your link!</div>}
      </section>}
      {view==="dice" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>🎲 Dice</h2>
          <p>{diceRes?.error ? "Error: "+diceRes.error :
              diceRes ? (diceRes.won ? "🎉 Rolled "+diceRes.roll+" — won "+(Number(diceRes.payout_nano)/1e9)+" GRAM!"
                                     : "💀 Rolled "+diceRes.roll+" — lost "+bet+" GRAM")
                      : "Pick Low, High or an exact number"}</p></div>
        <div className="case"><b>Bet: {bet} GRAM</b>
          <div>{[0.1,0.5,1,5,10,25].map(b=>
            <button key={b} disabled={busy} onClick={()=>setBet(b)} style={bet===b?{outline:"2px solid #fff"}:{}}>{b}</button>)}
          </div>
        </div>
        <div className="case">
          <button disabled={busy} onClick={()=>playDice("low")}>Low 1-3 · 1.94x</button>
          <button disabled={busy} onClick={()=>playDice("high")}>High 4-6 · 1.94x</button>
        </div>
        <div className="case"><b>Exact number · 5.7x</b>
          <div>{[1,2,3,4,5,6].map(n=>
            <button key={n} disabled={busy} onClick={()=>playDice(String(n))}>{n}</button>)}
          </div>
        </div>
      </section>}
      {view==="mines" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>💣 Mines</h2><p>{mines?.msg ?? "Choose bet and mines, then start"}</p></div>
        {(!mines || mines.over) && <>
          <div className="case"><b>Bet: {bet} GRAM</b>
            <div>{[0.1,0.5,1,5,10,25].map(b=>
              <button key={b} onClick={()=>setBet(b)} style={bet===b?{outline:"2px solid #fff"}:{}}>{b}</button>)}
            </div>
          </div>
          <div className="case"><b>Mines: {mineCount}</b>
            <div>{[3,5,10].map(n=>
              <button key={n} onClick={()=>setMineCount(n)} style={mineCount===n?{outline:"2px solid #fff"}:{}}>{n} 💣</button>)}
            </div>
            <button disabled={busy} onClick={startMines}>Start game</button>
          </div>
        </>}
        {mines && <div className="case">
          <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:6}}>
            {Array.from({length:25},(_,i)=>{
              const isOpen=mines.opened?.includes(i);
              const isMine=mines.positions?.includes(i);
              return <button key={i} disabled={busy||mines.over||isOpen}
                onClick={()=>revealCell(i)} style={{aspectRatio:"1",fontSize:20}}>
                {isMine?"💣":isOpen?"💎":"?"}</button>;
            })}
          </div>
          {!mines.over && mines.opened.length>0 &&
            <button disabled={busy} onClick={cashoutMines}>Cash out {mines.cashout?.toFixed(2)} GRAM</button>}
        </div>}
        <p style={{textAlign:"center",opacity:.55,fontSize:12,marginTop:14}}>
          Gift data by <a href="https://t.me/GiftChanges" target="_blank" rel="noreferrer" style={{color:"inherit"}}>@GiftChanges</a>
        </p>
      </section>}
      {view==="upgrade" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>⬆️ Upgrade</h2>
          <p>{upRes?.error ? "Error: "+upRes.error :
              upRes ? (upRes.won ? "🎉 "+upRes.from+" → "+upRes.to+"! You won!"
                                 : "💀 "+upRes.from+" burned. Chance was "+(upRes.chance*100).toFixed(1)+"%")
                    : "Pick your gift and a target"}</p></div>
        <div className="case"><b>Your gift</b>
          {inv.length===0 && <small>Inventory is empty, open a box first</small>}
          {inv.map(i=><button key={i.id} onClick={()=>setUpSrc(i)}
            style={upSrc?.id===i.id?{outline:"2px solid #fff"}:{}}>
            {i.name} · {Number(i.floor_price_nano)/1e9} GRAM</button>)}
        </div>
        <div className="case"><b>Target</b>
          {gifts.filter(g=>!upSrc || Number(g.floor_price_nano)>Number(upSrc.floor_price_nano))
            .map(g=><button key={g.id} onClick={()=>setUpTgt(g)}
              style={upTgt?.id===g.id?{outline:"2px solid #fff"}:{}}>
              {g.image_url && <img src={g.image_url} style={{width:28,height:28,borderRadius:8,verticalAlign:"middle",marginRight:6}}/>}{g.name} · {Number(g.floor_price_nano)/1e9} GRAM</button>)}
        </div>
        {upSrc && upTgt && <div className="case">
          <b>Chance: {((Number(upSrc.floor_price_nano)/Number(upTgt.floor_price_nano))*95).toFixed(1)}%</b>
          <button disabled={busy} onClick={doUpgrade}>{busy?"...":"Upgrade!"}</button>
        </div>}
      </section>}
      {view==="plinko" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>🔻 Plinko</h2>
          <p>{plRes?.error ? "Error: "+plRes.error :
              plRes && plStep>=8 ? (plRes.mult>=1 ? "🎉 " : "💧 ")+plRes.mult+"x · +"+(Number(plRes.payout_nano)/1e9).toFixed(2)+" GRAM"
              : "Drop the ball, land on a multiplier"}</p></div>
        <div className="case" style={{position:"relative",paddingTop:34,overflow:"hidden"}}>
          {plRes && plStep>=0 && <div style={{position:"absolute",fontSize:22,zIndex:2,
            top:28+plStep*27+(plStep>=9?20:0), left:"calc(50% + "+(plRes.path.slice(0,plStep).reduce((a:number,b:number)=>a+(b?19:-19),0)-11)+"px)",
            transition:"top .26s ease-in, left .26s ease-in-out"}}>⚪</div>}
          {[1,2,3,4,5,6,7,8].map(row=><div key={row} style={{display:"flex",justifyContent:"center",gap:26,height:27}}>
            {Array.from({length:row+1}).map((_,i)=><span key={i} style={{color:"#8b7fd4",fontSize:12}}>●</span>)}
          </div>)}
          <div style={{display:"flex",gap:4,marginTop:6}}>
            {({low:[5.3,2,1.05,0.95,0.5,0.95,1.05,2,5.3],
               med:[12,2.8,1.2,0.65,0.4,0.65,1.2,2.8,12],
               high:[27,3.8,1.4,0.3,0.2,0.3,1.4,3.8,27]} as any)[plRisk]
              .map((m:number,i:number)=><div key={i} style={{flex:1,textAlign:"center",fontSize:11,padding:"6px 0",borderRadius:8,
                background: plRes && plStep>=8 && plRes.slot===i ? "#ffd54a" : m>=2 ? "#7b2ff7" : m>=1 ? "#2e7d5b" : "#3a3f6b",
                color: plRes && plStep>=8 && plRes.slot===i ? "#111" : "#fff",fontWeight:700}}>{m}x</div>)}
          </div>
        </div>
        <div className="case"><b>Bet: {plBet} GRAM</b>
          <div>{[0.1,0.5,1,5,10,25].map(b=><button key={b} onClick={()=>setPlBet(b)}
            style={plBet===b?{outline:"2px solid #fff"}:{}}>{b}</button>)}</div>
        </div>
        <div className="case"><b>Risk</b>
          <div>{["low","med","high"].map(r=><button key={r} onClick={()=>setPlRisk(r)}
            style={plRisk===r?{outline:"2px solid #fff"}:{}}>{r}</button>)}</div>
          <button disabled={busy} onClick={dropPlinko}>{busy?"Dropping...":"Drop ball"}</button>
        </div>
      </section>}
      {view==="spins" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>🎡 Spins</h2>
          <p>{spRes?.error ? "Error: "+spRes.error :
              spinning ? "Spinning..." :
              spRes ? (Number(spRes.payout_nano)>0 ? "🎉 +"+(Number(spRes.payout_nano)/1e9).toFixed(2)+" GRAM" : "💧 Nothing this time")
              : spFree ? "Daily free spin" : "Spin the wheel"}</p></div>
        <div className="case" style={{display:"flex",flexDirection:"column",alignItems:"center"}}>
          <div style={{fontSize:24,marginBottom:-6,zIndex:2}}>🔻</div>
          {(()=>{ const segs=spFree?[0,0.05,0.1,0.2,0.5,1]:[0,0.5,1,1.5,2,3,5,10];
            const cols=["#3a3f6b","#2e7d5b","#2563eb","#7b2ff7","#c026d3","#ea580c","#dc2626","#ffd54a"];
            const ang=360/segs.length;
            return <div style={{width:260,height:260,borderRadius:"50%",position:"relative",
              border:"6px solid #2a2f5a",transition:"transform 3.5s cubic-bezier(.12,.8,.08,1)",
              transform:"rotate("+spRot+"deg)",
              background:"conic-gradient("+segs.map((_,i)=>cols[i%cols.length]+" "+(i*ang)+"deg "+((i+1)*ang)+"deg").join(",")+")"}}>
              {segs.map((v,i)=><div key={i} style={{position:"absolute",inset:0,
                transform:"rotate("+(i*ang+ang/2)+"deg)"}}>
                <span style={{position:"absolute",top:14,left:"50%",transform:"translateX(-50%)",
                  fontWeight:800,fontSize:15,color:v===10||v===1&&spFree?"#111":"#fff"}}>
                  {spFree?v:v+"x"}</span></div>)}
              <div style={{position:"absolute",inset:"42%",borderRadius:"50%",background:"#171a33",
                display:"flex",alignItems:"center",justifyContent:"center",fontSize:22}}>7</div>
            </div>; })()}
        </div>
        <div className="case"><b>Mode</b>
          <div>
            <button onClick={()=>setSpFree(false)} style={!spFree?{outline:"2px solid #fff"}:{}}>Paid</button>
            <button onClick={()=>setSpFree(true)} style={spFree?{outline:"2px solid #fff"}:{}}>
              Free {spAvail?"✅":"(used today)"}</button>
          </div>
          {!spFree && <><b>Bet: {spBet} GRAM</b>
          <div>{[0.1,0.5,1,5,10,25].map(b=><button key={b} onClick={()=>setSpBet(b)}
            style={spBet===b?{outline:"2px solid #fff"}:{}}>{b}</button>)}</div></>}
          <button disabled={busy||(spFree&&!spAvail)} onClick={doSpin}>
            {spinning?"Spinning...":spFree?"Free spin":"Spin"}</button>
        </div>
      </section>}
      {view==="crafts" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>🔨 Crafts</h2>
          <p>{crRes?.error ? "Error: "+crRes.error :
              crRes ? "x"+crRes.mult.toFixed(2)+" → "+crRes.result.name+" ("+(Number(crRes.result.floor_price_nano)/1e9)+" GRAM)"+
                      (Number(crRes.remainder_nano)>0 ? " + "+(Number(crRes.remainder_nano)/1e9).toFixed(2)+" GRAM" : "")
              : "Merge your gifts into one"}</p></div>
        <div className="case"><b>Craft Slots {crSel.length}/10</b> <small>Min 2 gifts</small>
          <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:8,marginTop:10}}>
            {Array.from({length:10}).map((_,i)=>{
              const it=crSel[i];
              return <div key={i} onClick={()=>it&&setCrSel(crSel.filter(x=>x.id!==it.id))}
                style={{aspectRatio:"1",borderRadius:12,display:"flex",flexDirection:"column",
                alignItems:"center",justifyContent:"center",fontSize:10,textAlign:"center",padding:4,
                border:it?"2px solid #7b2ff7":"2px dashed #444",
                background:it?"#241b4d":"transparent",color:it?"#fff":"#666"}}>
                {it?<><span style={{fontSize:20}}>🎁</span>{it.name}<b>{Number(it.floor_price_nano)/1e9}</b></>:"+"}
              </div>;})}
          </div>
        </div>
        <div className="case"><b>Your gifts</b>
          {inv.length===0 && <small>Inventory is empty</small>}
          {inv.map(i=>{ const sel=crSel.some(x=>x.id===i.id);
            return <button key={i.id} disabled={busy}
              onClick={()=>setCrSel(sel?crSel.filter(x=>x.id!==i.id):crSel.length<10?[...crSel,i]:crSel)}
              style={sel?{outline:"2px solid #7b2ff7",opacity:.55}:{}}>
              {i.name} · {Number(i.floor_price_nano)/1e9} GRAM</button>;})}
        </div>
        <div className="case"><b>Choose mode</b>
          <div style={{display:"flex",gap:8}}>
            {[["safe","🛡️ Safe","x2","min 2"],["normal","🎯 Normal","x8","min 5"],["risky","🔥 Risky","x100","min 15"]]
              .map(([m,label,cap,min])=><button key={m} onClick={()=>setCrMode(m)}
                style={{flex:1,...(crMode===m?{outline:"2px solid #7b2ff7"}:{})}}>
                {label}<br/><b style={{fontSize:20}}>{cap}</b><br/><small>{min} GRAM</small></button>)}
          </div>
          <p>Craft total: <b>{crSel.reduce((a,i)=>a+Number(i.floor_price_nano),0)/1e9} GRAM</b>
             {" → "}You get 1 gift worth <b>{crRes?((Number(crRes.result.floor_price_nano)+Number(crRes.remainder_nano))/1e9).toFixed(2):"?"}</b></p>
          {crStrip.length>0 && <div style={{position:"relative",overflow:"hidden",borderRadius:12,background:"#14172e",padding:"10px 0"}}>
            <div style={{position:"absolute",left:"50%",top:0,bottom:0,width:2,background:"#ffd54a",zIndex:2}}/>
            <div style={{display:"flex",gap:8,paddingLeft:8,width:"max-content",
              transform:"translateX("+crOff+"px)",
              transition:crOff===0?"none":"transform 3.3s cubic-bezier(.1,.7,.05,1)"}}>
              {crStrip.map((v,i)=><div key={i} style={{width:68,textAlign:"center",padding:"10px 0",
                borderRadius:10,fontWeight:800,
                background:v>=2?"#7b2ff7":v>=1?"#2e2a5e":"#23263f",
                color:v>=1?"#fff":"#888"}}>x{v.toFixed(2)}</div>)}
            </div>
          </div>}
          <button disabled={busy||crSel.length<2} onClick={doCraft}>
            {busy?"Crafting...":crSel.length<2?"Add at least 2 gifts to start":"Craft!"}</button>
        </div>
      </section>}
      {view==="rocket" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero" style={{position:"relative",overflow:"hidden",minHeight:190}}>
          <h2>🚀 Rocket</h2>
          <div style={{fontSize:44,fontWeight:900,
            color:rk?.phase==="crashed"?"#ff5252":rk?.phase==="flying"?"#69f0ae":"#fff"}}>
            {rk ? rk.multiplier.toFixed(2)+"x" : "..."}
          </div>
          <p>{!rk ? "Loading..." :
              rk.phase==="waiting" ? "Next launch in "+(rk.ms_left/1000).toFixed(1)+"s — place your bet!" :
              rk.phase==="flying" ? "Flying... cash out before it crashes!" :
              "💥 Crashed at "+(rk.crash_point??rk.multiplier).toFixed(2)+"x"}</p>
          <div style={{position:"absolute",fontSize:40,transition:"all .15s linear",
            left:(8+Math.min(78,Math.log(Math.max(1,rk?.multiplier??1))*28))+"%",
            bottom:(12+Math.min(120,Math.log(Math.max(1,rk?.multiplier??1))*55))+"px",
            transform:"rotate(45deg)"}}>
            {rk?.phase==="crashed"?"💥":"🚀"}
          </div>
          {rkMsg && <p>{rkMsg}</p>}
        </div>
        {rk?.history?.length>0 && <div style={{display:"flex",gap:6,overflowX:"auto",padding:"4px 0"}}>
          {rk.history.map((h:number,i:number)=><span key={i} style={{padding:"4px 10px",borderRadius:99,
            fontWeight:800,fontSize:13,whiteSpace:"nowrap",
            background:h>=2?"#7b2ff7":h>=1.5?"#2e2a5e":"#3a2030",
            color:h>=1.5?"#fff":"#ff8a80"}}>{h.toFixed(2)}x</span>)}
        </div>}
        <div className="case"><b>Bet: {rkBet} GRAM</b>
          <div>{[0.1,0.5,1,5,10,25].map(b=>
            <button key={b} onClick={()=>setRkBet(b)} style={rkBet===b?{outline:"2px solid #fff"}:{}}>{b}</button>)}
          </div>
          {rk?.phase==="flying" && rk?.my_bet && rk.my_bet.cashout_mult===null
            ? <button onClick={rkCashout} style={{background:"#00c853",fontSize:18}}>
                Cash out {(rkBet*rk.multiplier).toFixed(2)} GRAM</button>
            : <button disabled={busy||rk?.phase!=="waiting"||!!rk?.my_bet} onClick={rkPlaceBet}>
                {rk?.my_bet ? "Bet placed ✓" : rk?.phase==="waiting" ? "Place bet" : "Wait for next round"}</button>}
        </div>
        <div className="case"><b>Players ({rk?.players?.length??0})</b>
          {(!rk || rk.players.length===0) && <small>No bets yet this round</small>}
          {rk?.players?.map((p:any,i:number)=><div key={i} style={{display:"flex",justifyContent:"space-between",padding:"4px 0"}}>
            <span>{p.name}</span>
            <span>{Number(p.bet_nano)/1e9} GRAM</span>
            <b style={{color:p.cashout_mult?"#69f0ae":rk.phase==="crashed"?"#ff5252":"#aaa"}}>
              {p.cashout_mult ? p.cashout_mult.toFixed(2)+"x · +"+(Number(p.payout_nano)/1e9).toFixed(2)
                               : rk.phase==="crashed" ? "💥 lost" : "…"}</b>
          </div>)}
        </div>
      </section>}
      {view==="pvp" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>⚔️ PvP Duels</h2>
          <p>{pvMsg || "Create a duel or join one — winner takes 95% of the pot"}</p></div>
        <div className="case"><b>Create duel: {pvBet} GRAM</b>
          <div>{[0.1,0.5,1,5,10,25,50].map(b=>
            <button key={b} onClick={()=>setPvBet(b)} style={pvBet===b?{outline:"2px solid #fff"}:{}}>{b}</button>)}
          </div>
          <button disabled={busy} onClick={pvCreate}>Create duel · win {(pvBet*1.9).toFixed(2)} GRAM</button>
        </div>
        <div className="case"><b>Open duels ({pv?.duels?.length??0})</b>
          {(!pv || pv.duels.length===0) && <small>No open duels — create the first one!</small>}
          {pv?.duels?.map((d:any)=><div key={d.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 0"}}>
            <span>{d.mine?"You":d.first_name}{d.username&&!d.mine?" @"+d.username:""}</span>
            <b>{Number(d.bet_nano)/1e9} GRAM</b>
            {d.mine
              ? <button disabled={busy} onClick={()=>pvCancel(d.id)}>Cancel</button>
              : <button disabled={busy} onClick={()=>pvJoin(d.id,d.bet_nano)}>Join ⚔️</button>}
          </div>)}
        </div>
        {pv?.history?.length>0 && <div className="case"><b>Your recent duels</b>
          {pv.history.map((h:any)=><div key={h.id} style={{display:"flex",justifyContent:"space-between",padding:"4px 0"}}>
            <span>{h.creator_name} vs {h.opponent_name}</span>
            <span>{Number(h.bet_nano)/1e9} GRAM</span>
            <b style={{color:h.won?"#69f0ae":"#ff5252"}}>{h.won?"🎉 won":"💀 lost"}</b>
          </div>)}
        </div>}
      </section>}
      {view==="leaderboard" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero"><h2>🏆 Leaderboard</h2>
          <p>{lb ? "Your rank: #"+lb.my_rank : "Loading..."}</p></div>
        <div className="case"><b>Top winners</b>
          {lb?.top?.map((p:any)=><div key={p.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 0",
              ...(p.me?{outline:"2px solid #7b2ff7",borderRadius:10,padding:"6px 8px"}:{})}}>
            <span style={{fontSize:18}}>{p.rank===1?"🥇":p.rank===2?"🥈":p.rank===3?"🥉":"#"+p.rank}</span>
            <span>{p.first_name}{p.username?" @"+p.username:""}{p.me?" (you)":""}</span>
            <span><b style={{color:"#69f0ae"}}>+{(Number(p.won_nano)/1e9).toFixed(2)}</b>
              <small> / {(Number(p.wagered_nano)/1e9).toFixed(2)} GRAM</small></span>
          </div>)}
          {lb && lb.top.length===0 && <small>No players yet</small>}
        </div>
      </section>}
      {view==="profile" && <section>
        <button className="back" onClick={()=>setView("home")}>← Back</button>
        <div className="hero">
          {prof?.user?.avatar_url
            ? <img src={prof.user.avatar_url} style={{width:72,height:72,borderRadius:"50%"}}/>
            : <div className="ava" style={{width:72,height:72,fontSize:32}}>7</div>}
          <h2>{prof?.user?.first_name ?? "..."}</h2>
          <p>{prof?.user?.username ? "@"+prof.user.username+" · " : ""}Level {prof?.level ?? 1}</p>
          {prof && <>
            <div style={{height:10,borderRadius:99,background:"#23263f",overflow:"hidden",margin:"10px 0 4px"}}>
              <div style={{height:"100%",borderRadius:99,background:"linear-gradient(90deg,#7b2ff7,#f107a3)",
                width:Math.min(100,(prof.xp/prof.next_level_xp)*100)+"%"}}/>
            </div>
            <small>{prof.xp} / {prof.next_level_xp} XP to level {prof.level+1}</small>
          </>}
        </div>
        {prof && <div className="case"><b>Stats</b>
          {[["🎲 Total bets", prof.stats.bets],
            ["💸 Wagered", (Number(prof.stats.wagered_nano)/1e9).toFixed(2)+" GRAM"],
            ["🏆 Won", (Number(prof.stats.won_nano)/1e9).toFixed(2)+" GRAM"],
            ["🔥 Biggest win", (Number(prof.stats.biggest_win_nano)/1e9).toFixed(2)+" GRAM"],
            ["🎁 Gifts owned", prof.inventory.cnt+" ("+(Number(prof.inventory.value_nano)/1e9).toFixed(2)+" GRAM)"],
            ["👥 Referrals", prof.referrals],
            ["🔑 Ref code", prof.user.ref_code],
          ].map(([k,v]:any)=><div key={k} style={{display:"flex",justifyContent:"space-between",padding:"6px 0"}}>
            <span>{k}</span><b>{v}</b></div>)}
        </div>}
      </section>}
      {view==="home" && <>
      <section className="hero"><h2>Open. Win. Withdraw gifts.</h2><p>Ref: {user?.ref_code}</p></section>
      <button className="mode" style={{width:"100%",marginBottom:10,aspectRatio:"auto",padding:"14px 0"}} onClick={loadLb}>🏆 Leaderboard</button>
      <button className="mode" style={{width:"100%",marginBottom:10,aspectRatio:"auto",padding:"14px 0",
        ...(bonus?.available?{outline:"2px solid #ffd54a"}:{opacity:.75})}}
        disabled={busy||!bonus?.available} onClick={claimBonus}>
        {bonusMsg || (bonus?.available
          ? "🎁 FREE24 — Claim your daily bonus!"+(bonus.streak>0?" (streak "+bonus.streak+" 🔥)":"")
          : bonus ? "🎁 FREE24 — next at "+new Date(bonus.next_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})
          : "🎁 FREE24")}
      </button>
      <section className="grid">
        {MODES.map(m => <button key={m} className="mode" onClick={()=>{ if(m==="Boxes") loadCases(); if(m==="Dice"){ setDiceRes(null); setView("dice"); } if(m==="Mines"){ setMines(null); setView("mines"); } if(m==="Upgrade") loadUpgrade(); if(m==="Plinko"){ setPlRes(null); setPlStep(-1); setView("plinko"); } if(m==="Spins") loadSpins(); if(m==="Crafts") loadCrafts(); if(m==="Rocket"){ setRkMsg(""); setView("rocket"); } if(m==="PvP"){ setPvMsg(""); setView("pvp"); } }}><span className="seven">7</span>{m}</button>)}
      </section>
      </>}
      <nav><button onClick={()=>setView("home")}>Home</button><button onClick={loadInv}>Inventory</button><button onClick={loadRef}>Friends</button><button onClick={loadProfile}>Profile</button></nav>
    </div>
  );
}
