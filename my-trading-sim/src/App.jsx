/*
Simple Trading Simulator - Single-file React component
Drop this file into a React + Tailwind (or Vite) project.

How to run quickly (Vite + React):
1. npm create vite@latest my-app --template react
2. cd my-app
3. npm install
4. Install Recharts: npm install recharts
5. Replace src/App.jsx with this file's contents.
6. npm run dev

Features:
- Mock NY-session gold price ticks using geometric Brownian motion
- Start / Pause / Speed control
- Buy (go long) and Sell (go short) with adjustable size and leverage
- Tracks balance, open position, unrealized & realized P/L
- Trade history and orders shown
- Small interactive price chart (recharts)
- State persists to localStorage

Notes:
- This is a toy simulator for practice. No real money, no latency, no slippage model other than simple spread.
- Values are USD per troy ounce.
*/

import React, { useEffect, useRef, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";

export default function TradingSimulator() {
  // Simulation controls
  const [running, setRunning] = useState(true);
  const [tickIntervalMs, setTickIntervalMs] = useState(1000); // speed

  // Market/price
  const [price, setPrice] = useState(2380.0); // starting USD/oz (example)
  const [history, setHistory] = useState(() => {
    const saved = window.localStorage.getItem("ts_history");
    return saved ? JSON.parse(saved) : [{ time: new Date().toLocaleTimeString(), price: 2380.0 }];
  });

  // Account
  const [balance, setBalance] = useState(() => {
    const saved = window.localStorage.getItem("ts_balance");
    return saved ? Number(saved) : 100000; // starting $100k
  });
  const [realizedPL, setRealizedPL] = useState(() => {
    const saved = window.localStorage.getItem("ts_realized");
    return saved ? Number(saved) : 0;
  });

  // Position state: we allow both long and short but single net position
  const [position, setPosition] = useState(() => {
    const saved = window.localStorage.getItem("ts_position");
    return (
      saved && JSON.parse(saved)
    ) || {
      size: 0, // in ounces (positive => long, negative => short)
      entryPrice: 0,
    };
  });

  // Order inputs
  const [orderSize, setOrderSize] = useState(1); // ounces per order
  const [leverage, setLeverage] = useState(1); // simple
  const [spread, setSpread] = useState(0.12); // USD spread

  const [tradeHistory, setTradeHistory] = useState(() => {
    const saved = window.localStorage.getItem("ts_trades");
    return saved ? JSON.parse(saved) : [];
  });

  const mu = useRef(0.00002); // drift per tick
  const sigma = useRef(0.0012); // volatility per tick

  // Keep interval in ref to allow changing speed
  const tickRef = useRef();

  // Utility: simulate next price using geometric Brownian motion
  function nextPrice(current) {
    const dt = tickIntervalMs / 1000; // seconds, scale matters
    const z = gaussianRandom();
    const newPrice = current * Math.exp((mu.current - 0.5 * sigma.current ** 2) * dt + sigma.current * Math.sqrt(dt) * z);
    return Number(newPrice.toFixed(2));
  }

  // Box-Muller for gaussian
  function gaussianRandom() {
    let u = 0,
      v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  // Price tick effect
  useEffect(() => {
    if (!running) return;
    function tick() {
      setPrice((p) => {
        const np = nextPrice(p);
        const t = new Date().toLocaleTimeString();
        setHistory((h) => {
          const nh = [...h, { time: t, price: np }].slice(-240);
          window.localStorage.setItem("ts_history", JSON.stringify(nh));
          return nh;
        });
        return np;
      });
    }

    tickRef.current = setInterval(tick, tickIntervalMs);
    return () => clearInterval(tickRef.current);
  }, [running, tickIntervalMs]);

  // Persist account & positions
  useEffect(() => {
    window.localStorage.setItem("ts_balance", String(balance));
  }, [balance]);
  useEffect(() => {
    window.localStorage.setItem("ts_position", JSON.stringify(position));
  }, [position]);
  useEffect(() => {
    window.localStorage.setItem("ts_trades", JSON.stringify(tradeHistory));
  }, [tradeHistory]);
  useEffect(() => {
    window.localStorage.setItem("ts_realized", String(realizedPL));
  }, [realizedPL]);

  // Calculations for UI
  const unrealizedPL = (() => {
    if (position.size === 0) return 0;
    const pnl = (price - position.entryPrice) * position.size; // positive if long and price up
    return Number(pnl.toFixed(2));
  })();

  const equity = Number((balance + realizedPL + unrealizedPL).toFixed(2));

  // Execute market buy (go long or reduce short)
  function handleBuy() {
    const marketPrice = Number((price + spread / 2).toFixed(2));
    const size = Number(orderSize) * leverage;

    // If existing short position, this reduces/flip
    if (position.size < 0) {
      const coverSize = Math.min(size, Math.abs(position.size));
      const realized = (position.entryPrice - marketPrice) * coverSize; // profit when covering a short
      setRealizedPL((r) => Number((r + realized).toFixed(2)));
      setTradeHistory((th) => [
        { time: new Date().toLocaleTimeString(), side: "Buy(Cover)", size: coverSize, price: marketPrice, pnl: Number(realized.toFixed(2)) },
        ...th,
      ].slice(0, 200));

      // reduce short
      const newSize = position.size + coverSize; // less negative
      if (newSize === 0) {
        setPosition({ size: 0, entryPrice: 0 });
      } else {
        setPosition((pos) => ({ ...pos, size: newSize }));
      }
      return;
    }

    // Opening/increasing long
    const newSize = position.size + size;
    // compute new average entry price
    const newEntryPrice = position.size === 0 ? marketPrice : ((position.entryPrice * position.size + marketPrice * size) / newSize);
    setPosition({ size: newSize, entryPrice: Number(newEntryPrice.toFixed(2)) });
    setTradeHistory((th) => [{ time: new Date().toLocaleTimeString(), side: "Buy", size, price: marketPrice, pnl: 0 }, ...th].slice(0, 200));
  }

  // Execute market sell (go short or reduce long)
  function handleSell() {
    const marketPrice = Number((price - spread / 2).toFixed(2));
    const size = Number(orderSize) * leverage;

    if (position.size > 0) {
      // closing / reducing long
      const closeSize = Math.min(size, position.size);
      const realized = (marketPrice - position.entryPrice) * closeSize; // profit closing long
      setRealizedPL((r) => Number((r + realized).toFixed(2)));
      setTradeHistory((th) => [
        { time: new Date().toLocaleTimeString(), side: "Sell(Exit)", size: closeSize, price: marketPrice, pnl: Number(realized.toFixed(2)) },
        ...th,
      ].slice(0, 200));

      const newSize = position.size - closeSize;
      if (newSize === 0) {
        setPosition({ size: 0, entryPrice: 0 });
      } else {
        setPosition((pos) => ({ ...pos, size: newSize }));
      }
      return;
    }

    // Opening/increasing short
    const newSize = position.size - size; // more negative
    const newEntryPrice = position.size === 0 ? marketPrice : ((position.entryPrice * Math.abs(position.size) + marketPrice * size) / Math.abs(newSize));
    setPosition({ size: newSize, entryPrice: Number(newEntryPrice.toFixed(2)) });
    setTradeHistory((th) => [{ time: new Date().toLocaleTimeString(), side: "Sell(Short)", size, price: marketPrice, pnl: 0 }, ...th].slice(0, 200));
  }

  // Close all positions
  function closeAll() {
    if (position.size === 0) return;
    const marketPrice = price;
    const realized = (marketPrice - position.entryPrice) * position.size; // works for both sign
    setRealizedPL((r) => Number((r + realized).toFixed(2)));
    setTradeHistory((th) => [{ time: new Date().toLocaleTimeString(), side: "CloseAll", size: position.size, price: marketPrice, pnl: Number(realized.toFixed(2)) }, ...th].slice(0, 200));
    setPosition({ size: 0, entryPrice: 0 });
  }

  // Reset simulator
  function resetSim() {
    if (!confirm("Reset simulator? This will clear balances and history.")) return;
    setBalance(100000);
    setRealizedPL(0);
    setPosition({ size: 0, entryPrice: 0 });
    setTradeHistory([]);
    setHistory([{ time: new Date().toLocaleTimeString(), price: 2380 }]);
    setPrice(2380);
    window.localStorage.clear();
  }

  // Withdraw / deposit for simple balance adjustments
  function deposit(amount) {
    setBalance((b) => Number((b + amount).toFixed(2)));
  }

  // UI layout
  return (
    <div className="min-h-screen bg-gray-100 p-6 font-sans">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white p-4 rounded-2xl shadow">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-2xl font-bold">Toy NY Gold Trading Simulator</h1>
              <p className="text-sm text-gray-500">Mock ticks • Market orders only • Practice entries & exits</p>
            </div>
            <div className="text-right">
              <div className="text-xs text-gray-500">Equity</div>
              <div className="text-lg font-mono">${equity.toLocaleString()}</div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-3 bg-gray-50 rounded-lg">
              <div className="text-xs text-gray-500">Price (USD / oz)</div>
              <div className="text-3xl font-mono">${price.toLocaleString()}</div>
              <div className="text-sm text-gray-600">Unrealized P/L: <span className={unrealizedPL>=0?"text-green-600 font-bold":"text-red-600 font-bold"}>${unrealizedPL.toLocaleString()}</span></div>
            </div>

            <div className="p-3 bg-gray-50 rounded-lg">
              <div className="text-xs text-gray-500">Position</div>
              <div className="text-lg font-mono">{position.size === 0 ? "Flat" : `${position.size>0?"Long":"Short"} ${Math.abs(position.size)} oz`}</div>
              <div className="text-sm text-gray-600">Entry: {position.entryPrice || "—"}</div>
            </div>

            <div className="p-3 bg-gray-50 rounded-lg">
              <div className="text-xs text-gray-500">Account</div>
              <div className="text-lg font-mono">${balance.toLocaleString()}</div>
              <div className="text-sm text-gray-600">Realized: ${realizedPL.toLocaleString()}</div>
            </div>
          </div>

          <div className="mt-6">
            <div className="flex gap-3 items-center">
              <button onClick={() => setRunning((r) => !r)} className="px-4 py-2 rounded-xl bg-blue-600 text-white">{running ? "Pause" : "Start"}</button>
              <button onClick={() => setTickIntervalMs(250)} className="px-3 py-2 rounded-lg bg-gray-200">Fast</button>
              <button onClick={() => setTickIntervalMs(500)} className="px-3 py-2 rounded-lg bg-gray-200">Normal</button>
              <button onClick={() => setTickIntervalMs(1000)} className="px-3 py-2 rounded-lg bg-gray-200">Slow</button>

              <div className="ml-auto flex items-center gap-2">
                <label className="text-sm text-gray-600">Spread</label>
                <input type="number" step="0.01" value={spread} onChange={(e)=>setSpread(Number(e.target.value))} className="w-20 p-1 rounded border" />
              </div>
            </div>

            <div className="mt-4 w-full h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history.map((d, i) => ({ name: i, time: d.time, price: d.price }))}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="time" hide />
                  <YAxis domain={["dataMin - 20", "dataMax + 20"]} />
                  <Tooltip formatter={(val) => `$${val}`} />
                  <Line type="monotone" dataKey="price" stroke="#8884d8" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-4 flex flex-col md:flex-row gap-3">
              <div className="flex-1 bg-white p-4 rounded-lg shadow-sm">
                <div className="flex items-center gap-2">
                  <label className="text-sm">Order size (oz)</label>
                  <input type="number" min="0.01" step="0.01" value={orderSize} onChange={(e)=>setOrderSize(Number(e.target.value))} className="w-28 p-1 rounded border" />
                  <label className="text-sm">Leverage</label>
                  <input type="number" min="1" max="50" value={leverage} onChange={(e)=>setLeverage(Number(e.target.value))} className="w-20 p-1 rounded border" />
                </div>

                <div className="mt-3 flex gap-3">
                  <button onClick={handleBuy} className="px-4 py-2 bg-green-600 text-white rounded-xl">Buy</button>
                  <button onClick={handleSell} className="px-4 py-2 bg-red-600 text-white rounded-xl">Sell</button>
                  <button onClick={closeAll} className="px-3 py-2 bg-yellow-400 rounded-xl">Close All</button>
                </div>

                <div className="mt-3 text-sm text-gray-600">Market orders executed at mid-price ± spread/2. Long P/L = (Price - entry) * size.</div>
              </div>

              <div className="w-80 bg-white p-4 rounded-lg shadow-sm">
                <div className="flex justify-between items-center">
                  <div className="text-sm text-gray-500">Session Controls</div>
                  <div className="text-sm">Speed: {tickIntervalMs} ms</div>
                </div>

                <div className="mt-3 flex flex-col gap-2">
                  <button onClick={()=>deposit(10000)} className="px-3 py-2 bg-gray-200 rounded">Deposit $10,000</button>
                  <button onClick={()=>deposit(-10000)} className="px-3 py-2 bg-gray-200 rounded">Withdraw $10,000</button>
                  <button onClick={resetSim} className="px-3 py-2 bg-red-50 text-red-600 rounded">Reset Simulator</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl shadow">
          <h2 className="font-bold">Trade History</h2>
          <div className="mt-3 max-h-72 overflow-auto text-sm">
            <table className="w-full table-auto text-left">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th>Time</th>
                  <th>Side</th>
                  <th>Size</th>
                  <th>Price</th>
                  <th>P&L</th>
                </tr>
              </thead>
              <tbody>
                {tradeHistory.length === 0 && (
                  <tr><td colSpan={5} className="text-gray-400">No trades yet</td></tr>
                )}
                {tradeHistory.map((t, i) => (
                  <tr key={i} className="border-t">
                    <td className="py-2 text-xs">{t.time}</td>
                    <td className="py-2">{t.side}</td>
                    <td className="py-2">{t.size}</td>
                    <td className="py-2">${t.price}</td>
                    <td className={`py-2 ${t.pnl >= 0 ? 'text-green-600' : 'text-red-600'}`}>${Number(t.pnl).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 text-sm text-gray-600">
            <div>Realized P/L: <span className="font-mono">${realizedPL.toLocaleString()}</span></div>
            <div>Unrealized P/L: <span className="font-mono">${unrealizedPL.toLocaleString()}</span></div>
            <div className="mt-2">Tips: Practice entry sizing and exits. This toy omits margin calls and funding fees.</div>
          </div>
        </div>
      </div>

      <footer className="max-w-6xl mx-auto mt-6 text-sm text-gray-500">Built quick — tell me what extras you want: slippage, limit orders, margin calls, adjustable volatility, or export CSV.</footer>
    </div>
  );
}
