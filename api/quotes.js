module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  const codesParam = req.query.codes || "";
  const codes = codesParam.split(",").map(c => c.trim()).filter(Boolean);

  if (!codes.length) {
    return res.status(400).json({ error: "종목코드가 없습니다." });
  }

  const headers = {
    "User-Agent": "Mozilla/5.0 (Linux; Android 14; SM-S928N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    "Referer": "https://m.stock.naver.com/",
    "Accept": "application/json"
  };

  const toNum = (v) => {
    if (v === undefined || v === null) return 0;
    const n = Number(String(v).replace(/,/g, "").replace(/\+/g, "").trim());
    return Number.isNaN(n) ? 0 : n;
  };

  const fetchOne = async (code) => {
    try {
      const [basicRes, trendRes, priceRes] = await Promise.all([
        fetch(`https://m.stock.naver.com/api/stock/${code}/basic`, { headers }),
        fetch(`https://m.stock.naver.com/api/stock/${code}/trend`, { headers }),
        fetch(`https://m.stock.naver.com/api/stock/${code}/price?pageSize=20&page=1`, { headers })
      ]);

      const basic = await basicRes.json();
      const price = toNum(basic.closePrice);
      let change = toNum(basic.compareToPreviousClosePrice);
      let rate = toNum(basic.fluctuationsRatio);

      const dir = basic.compareToPreviousPrice?.name || "";
      if (dir === "FALLING" || dir === "LOWER_LIMIT") {
        change = -Math.abs(change);
        rate = -Math.abs(rate);
      }

      let supply = { foreign: 0, inst: 0, retail: 0 };
      try {
        const trends = await trendRes.json();
        if (Array.isArray(trends) && trends.length > 0) {
          const latest = trends[0];
          supply = {
            foreign: Number(((toNum(latest.foreignerPureBuyQuant) * price) / 1e8).toFixed(1)),
            inst: Number(((toNum(latest.organPureBuyQuant) * price) / 1e8).toFixed(1)),
            retail: Number(((toNum(latest.individualPureBuyQuant) * price) / 1e8).toFixed(1))
          };
        }
      } catch {}

      let rsi = 50.0;
      try {
        const prices = await priceRes.json();
        const closes = prices.map(p => toNum(p.closePrice)).reverse();
        if (closes.length >= 15) {
          const deltas = [];
          for (let i = 1; i < closes.length; i++) deltas.push(closes[i] - closes[i - 1]);
          const recent = deltas.slice(-14);
          const gains = recent.filter(d => d > 0).reduce((a, b) => a + b, 0) / 14;
          const losses = recent.filter(d => d < 0).reduce((a, b) => a + Math.abs(b), 0) / 14;
          rsi = losses === 0 ? 100 : Number((100 - 100 / (1 + gains / losses)).toFixed(1));
        }
      } catch {}

      return [code, { price, change, changeRate: rate, supply, rsi }];
    } catch (err) {
      return [code, { error: err.message }];
    }
  };

  const entries = await Promise.all(codes.map(fetchOne));
  return res.status(200).json({
    timestamp: new Date().toISOString(),
    data: Object.fromEntries(entries)
  });
};
