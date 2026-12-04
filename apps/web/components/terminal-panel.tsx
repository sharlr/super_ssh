"use client";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { io, Socket } from "socket.io-client";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Search, TerminalSquare, X } from "lucide-react";
import "@xterm/xterm/css/xterm.css";

const terminalThemes:Record<string,any>={
 midnight:{background:"#080d18",foreground:"#dce7f7",cursor:"#6bb6ff",selectionBackground:"#24476b",black:"#10131c",red:"#ff6b78",green:"#56d6a0",yellow:"#f2c66d",blue:"#6bb6ff",magenta:"#c792ea",cyan:"#65d6e8",white:"#dce7f7",brightBlack:"#65738b",brightRed:"#ff8b96",brightGreen:"#7ce8b7",brightYellow:"#ffdb8d",brightBlue:"#91c8ff",brightMagenta:"#d9adff",brightCyan:"#8ce8f2",brightWhite:"#ffffff"},
 classic:{background:"#050805",foreground:"#4ade80",cursor:"#86efac",selectionBackground:"#14532d",black:"#07110a",red:"#fb7185",green:"#4ade80",yellow:"#d9f99d",blue:"#60a5fa",magenta:"#c084fc",cyan:"#5eead4",white:"#bbf7d0",brightBlack:"#365b40",brightRed:"#fda4af",brightGreen:"#86efac",brightYellow:"#ecfccb",brightBlue:"#93c5fd",brightMagenta:"#d8b4fe",brightCyan:"#99f6e4",brightWhite:"#f0fdf4"},
 light:{background:"#f7f9fc",foreground:"#172033",cursor:"#2563eb",selectionBackground:"#bfdbfe",black:"#172033",red:"#b42335",green:"#137547",yellow:"#8a5a00",blue:"#1d4ed8",magenta:"#9333a6",cyan:"#0e7490",white:"#d7deea",brightBlack:"#667085",brightRed:"#dc3545",brightGreen:"#159957",brightYellow:"#b7791f",brightBlue:"#2563eb",brightMagenta:"#a855b8",brightCyan:"#0891b2",brightWhite:"#ffffff"},
 amber:{background:"#100d05",foreground:"#fbbf24",cursor:"#fde68a",selectionBackground:"#78350f",black:"#171006",red:"#ef6c55",green:"#a3a13a",yellow:"#fbbf24",blue:"#8aa6c1",magenta:"#c58b9b",cyan:"#72b7a5",white:"#f4dca1",brightBlack:"#66502a",brightRed:"#ff8a70",brightGreen:"#c3c15c",brightYellow:"#fde68a",brightBlue:"#b4c9dc",brightMagenta:"#e2aaba",brightCyan:"#9bd6c4",brightWhite:"#fff4d6"},
 solarized:{background:"#002b36",foreground:"#839496",cursor:"#2aa198",selectionBackground:"#586e75",black:"#073642",red:"#dc322f",green:"#859900",yellow:"#b58900",blue:"#268bd2",magenta:"#d33682",cyan:"#2aa198",white:"#eee8d5",brightBlack:"#586e75",brightRed:"#cb4b16",brightGreen:"#859900",brightYellow:"#b58900",brightBlue:"#268bd2",brightMagenta:"#6c71c4",brightCyan:"#2aa198",brightWhite:"#fdf6e3"}
};
const API=(process.env.NEXT_PUBLIC_API_URL||"http://localhost:4000").replace(/\/$/,"");
type Props={host:{id:string;name:string;hostname:string;port:number};token:string;onClose:()=>void};
type PendingKey={hostId:string;keyId:string;fingerprint:string;algorithm:string};
type Snippet={id:string;title:string;description:string;command:string;category:string};
export default function TerminalPanel({host,token,onClose}:Props){
 const container=useRef<HTMLDivElement>(null);const socketRef=useRef<Socket|null>(null);const terminalRef=useRef<Terminal|null>(null);const fitRef=useRef<FitAddon|null>(null);
 const [status,setStatus]=useState("Connecting…");const [error,setError]=useState("");const [pending,setPending]=useState<PendingKey|null>(null);const [trusting,setTrusting]=useState(false);
 const [fontSize,setFontSize]=useState(14);const [terminalTheme,setTerminalTheme]=useState("midnight");
 const [snippetSearch,setSnippetSearch]=useState("");const [category,setCategory]=useState("All");const [snippets,setSnippets]=useState<Snippet[]>([]);const [snippetMessage,setSnippetMessage]=useState("Loading your saved snippets…");
 const categories=useMemo(()=>["All",...Array.from(new Set(snippets.map(s=>s.category)))], [snippets]);
 const visibleSnippets=useMemo(()=>snippets.filter(s=>(category==="All"||s.category===category)&&(s.title+" "+s.description+" "+s.command+" "+s.category).toLowerCase().includes(snippetSearch.toLowerCase())),[snippets,category,snippetSearch]);
 useEffect(()=>{let cancelled=false;fetch(API+"/api/snippets",{headers:{Authorization:"Bearer "+token}}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.message||"Could not load snippets");return d as Snippet[]}).then(d=>{if(!cancelled){setSnippets(d);setSnippetMessage(d.length?"":"No personal snippets yet. Create snippets from the Snippets page.")}}).catch(e=>{if(!cancelled)setSnippetMessage(e instanceof Error?e.message:"Could not load snippets")});return()=>{cancelled=true}},[token]);
 useEffect(()=>{
  if(!container.current)return;
  const term=new Terminal({cursorBlink:true,convertEol:true,fontSize:13,fontFamily:"'Cascadia Code',Consolas,monospace",theme:terminalThemes[terminalTheme]||terminalThemes.midnight});
  terminalRef.current=term;
  const fit=new FitAddon();fitRef.current=fit;term.loadAddon(fit);term.open(container.current);requestAnimationFrame(()=>{try{fit.fit()}catch{}});
  const socket=io(API+"/terminal",{auth:{token},transports:["websocket"]});socketRef.current=socket;
  socket.on("connect",()=>setStatus("Authenticating…"));
  socket.on("terminal:authenticated",()=>{setStatus("Starting SSH…");socket.emit("terminal:start",{hostId:host.id});});
  socket.on("terminal:ready",()=>{setStatus("Connected");term.focus();});
  socket.on("terminal:data",(data:string)=>term.write(data));
  socket.on("terminal:host-key-required",(key:PendingKey)=>{setPending(key);setStatus("Host key approval required");});
  socket.on("terminal:error",(e:{message:string})=>{setError(e.message);setStatus("Connection error");});
  socket.on("terminal:closed",()=>setStatus("Disconnected"));
  socket.on("disconnect",()=>setStatus("Disconnected"));
  const input=term.onData(data=>socket.emit("terminal:input",{data}));
  const resize=()=>{try{fit.fit();socket.emit("terminal:resize",{cols:term.cols,rows:term.rows});}catch{}};
  const observer=new ResizeObserver(resize);if(container.current)observer.observe(container.current);
  window.addEventListener("resize",resize);
  return()=>{input.dispose();observer.disconnect();window.removeEventListener("resize",resize);socket.emit("terminal:stop");socket.disconnect();socketRef.current=null;terminalRef.current=null;fitRef.current=null;term.dispose();};
 },[host.id,token]);
 useEffect(()=>{try{const savedSize=Number(localStorage.getItem("ssh-terminal-font-size"));if(savedSize>=10&&savedSize<=28)setFontSize(savedSize);const savedTheme=localStorage.getItem("ssh-terminal-theme");if(savedTheme&&terminalThemes[savedTheme])setTerminalTheme(savedTheme)}catch{}},[]);
 useEffect(()=>{if(terminalRef.current){terminalRef.current.options.fontSize=fontSize;terminalRef.current.options.theme=terminalThemes[terminalTheme]||terminalThemes.midnight;requestAnimationFrame(()=>{try{fitRef.current?.fit();if(terminalRef.current)socketRef.current?.emit("terminal:resize",{cols:terminalRef.current.cols,rows:terminalRef.current.rows});}catch{}});}try{localStorage.setItem("ssh-terminal-font-size",String(fontSize));localStorage.setItem("ssh-terminal-theme",terminalTheme)}catch{}},[fontSize,terminalTheme]);
 function insertSnippet(command:string){socketRef.current?.emit("terminal:input",{data:command});terminalRef.current?.focus();setSnippetMessage("Pasted into the terminal. Press Enter to execute.");}
 function runSnippet(command:string){socketRef.current?.emit("terminal:input",{data:command+"\r"});terminalRef.current?.focus();setSnippetMessage("Command executed in the remote shell.");}
 async function trustKey(){if(!pending)return;setTrusting(true);setError("");try{const res=await fetch(API+"/api/hosts/"+pending.hostId+"/host-keys/"+pending.keyId+"/trust",{method:"POST",headers:{Authorization:"Bearer "+token}});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.message||"Could not trust host key");setPending(null);setStatus("Retrying SSH connection…");socketRef.current?.emit("terminal:start",{hostId:host.id});}catch(e){setError(e instanceof Error?e.message:"Trust operation failed")}finally{setTrusting(false)}}
 return <div className="terminal-backdrop"><section className="terminal-window"><header className="terminal-header"><div><strong>{host.name}</strong><span>{host.hostname}:{host.port} · {status}</span></div><button onClick={onClose} className="icon-button" aria-label="Close terminal"><X size={18}/></button></header>
 {error&&<div className="terminal-error">{error}</div>}
 {pending&&<div className="hostkey-warning"><div><strong>Verify SSH server identity</strong><p>Fingerprint: <code>{pending.fingerprint}</code></p><small>Compare this fingerprint with a trusted value supplied by your server administrator before approving it.</small></div><button className="primary-button" disabled={trusting} onClick={trustKey}>{trusting?"Saving…":"Trust key and retry"}</button></div>}
 <div className="terminal-workspace" style={{"--snippet-panel-width":`${Math.min(420,Math.max(280,280+(fontSize-14)*9))}px`} as CSSProperties}><div className="terminal-main"><div className="terminal-tools"><label>Font <button onClick={()=>setFontSize(v=>Math.max(10,v-1))}>−</button><b>{fontSize}px</b><button onClick={()=>setFontSize(v=>Math.min(28,v+1))}>＋</button></label><label>Theme <select value={terminalTheme} onChange={e=>setTerminalTheme(e.target.value)}><option value="midnight">Midnight</option><option value="classic">Classic green</option><option value="light">Light</option><option value="amber">Amber</option><option value="solarized">Solarized</option></select></label></div><div className="terminal-screen" ref={container}/><footer className="terminal-footer">SSH session runs on your API server. Close this window to terminate the connection.</footer></div>
 <aside className="snippet-sidebar" style={{"--snippet-title-size":`${Math.round(fontSize*0.82)}px`,"--snippet-body-size":`${Math.round(fontSize*0.72)}px`,"--snippet-small-size":`${Math.round(fontSize*0.60)}px`,"--snippet-code-size":`${Math.round(fontSize*0.64)}px`,"--snippet-button-size":`${Math.round(fontSize*0.68)}px`,"--snippet-space":`${Math.max(8,Math.round(fontSize*0.62))}px`} as CSSProperties}><div className="snippet-heading"><div><strong><TerminalSquare size={15}/> Command snippets</strong><small>{visibleSnippets.length} of your saved snippets</small></div></div>
 <div className="snippet-search"><Search size={15}/><input value={snippetSearch} onChange={e=>setSnippetSearch(e.target.value)} placeholder="Search snippets…"/></div>
 <div className="snippet-categories">{categories.map(c=><button key={c} className={category===c?"active":""} onClick={()=>setCategory(c)}>{c}</button>)}</div>
 <div className="snippet-list">{visibleSnippets.map((s,i)=><div className="snippet-item" key={s.id}><span className="snippet-item-top"><b>{s.title}</b></span><small>{s.description}</small><code>{s.command}</code><span className="snippet-actions"><button onClick={()=>runSnippet(s.command)} title="Execute this command immediately">Run</button><button onClick={()=>insertSnippet(s.command)} title="Insert command without executing">Paste</button></span></div>)}{visibleSnippets.length===0&&<p className="snippet-empty">{snippets.length?"No snippets match your search.":snippetMessage||"No personal snippets yet. Create some from the Snippets page."}</p>}</div>
 <div className="snippet-hint">{snippetMessage.startsWith("Command inserted")?snippetMessage:"Select a saved snippet to insert it at the terminal prompt. It will not execute until you press Enter."}</div></aside></div></section></div>;
}
