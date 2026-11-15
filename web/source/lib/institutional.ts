export type NormalizedInstitutional = {
  date: string;
  id: string;
  name: string;
  foreign: number;
  trust: number;
  dealer: number;
  total: number;
  source: string;
  market: "上市" | "上櫃";
  foreignBuy?: number;
  foreignSell?: number;
  trustBuy?: number;
  trustSell?: number;
  dealerBuy?: number;
  dealerSell?: number;
};

const clean = (v: unknown) =>
  String(v ?? "")
    .replaceAll(",", "")
    .trim();
export const num = (v: unknown) => {
  const s = clean(v);
  return /^-?\d+(?:\.\d+)?$/.test(s) ? Number(s) : 0;
};
const get = (r: any, ...keys: string[]) => {
  for (const k of keys)
    if (r && r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== "")
      return r[k];
  return undefined;
};
const iso = (raw: unknown) => {
  const s = clean(raw).replaceAll("/", "");
  if (/^\d{8}$/.test(s))
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (/^\d{7}$/.test(s)) {
    const y = Number(s.slice(0, 3)) + 1911;
    return `${y}-${s.slice(3, 5)}-${s.slice(5, 7)}`;
  }
  return String(raw || "");
};

export function parseTwseT86(j: any): NormalizedInstitutional[] {
  const fields: string[] = Array.isArray(j?.fields) ? j.fields : [],
    idx = (name: string, alts: string[] = []) => {
      let i = fields.findIndex((x) => x === name);
      if (i < 0) i = fields.findIndex((x) => alts.some((a) => x.includes(a)));
      return i;
    };
  const code = idx("證券代號", ["證券代號"]),
    name = idx("證券名稱", ["證券名稱"]),
    foreign = idx("外陸資買賣超股數(不含外資自營商)", ["外陸資", "買賣超股數"]),
    trust = idx("投信買賣超股數", ["投信買賣超股數"]),
    dealer = idx("自營商買賣超股數", ["自營商買賣超股數"]),
    total = idx("三大法人買賣超股數", ["三大法人買賣超股數"]);
  const fBuy = idx("外陸資買進股數(不含外資自營商)", ["外陸資買進股數"]),
    fSell = idx("外陸資賣出股數(不含外資自營商)", ["外陸資賣出股數"]),
    tBuy = idx("投信買進股數", ["投信買進股數"]),
    tSell = idx("投信賣出股數", ["投信賣出股數"]);
  const dBuy=idx('自營商買進股數(自行買賣)'),dSell=idx('自營商賣出股數(自行買賣)'),hBuy=idx('自營商買進股數(避險)'),hSell=idx('自營商賣出股數(避險)');
  const date = iso(j?.date || "");
  if ([code, name, foreign, trust, dealer, total].some((i) => i < 0)) return [];
  return (j?.data || [])
    .filter((r: any[]) =>
      [foreign, trust, dealer, total].every(
        (i) => clean(r[i]) !== "" && /^-?\d+(?:\.\d+)?$/.test(clean(r[i])),
      ),
    )
    .map((r: any[]) => ({
      date,
      id: clean(r[code]),
      name: clean(r[name]),
      foreign: num(r[foreign]),
      trust: num(r[trust]),
      dealer: num(r[dealer]),
      total: num(r[total]),
      source: "TWSE T86",
      dealerBuy:[dBuy,hBuy].every(i=>i>=0&&/^\d+$/.test(clean(r[i])))?num(r[dBuy])+num(r[hBuy]):undefined,
      dealerSell:[dSell,hSell].every(i=>i>=0&&/^\d+$/.test(clean(r[i])))?num(r[dSell])+num(r[hSell]):undefined,
      market: "上市" as const,
      foreignBuy: fBuy >= 0 ? num(r[fBuy]) : undefined,
      foreignSell: fSell >= 0 ? num(r[fSell]) : undefined,
      trustBuy: tBuy >= 0 ? num(r[tBuy]) : undefined,
      trustSell: tSell >= 0 ? num(r[tSell]) : undefined,
    }))
    .filter((r: NormalizedInstitutional) => /^\d{4,6}$/.test(r.id));
}

/** Alternate table envelope only when the publisher supplies the same explicit schema. */
type TpexReport={stat?:string;date?:string;fields?:string[];aaData?:unknown[][];iTotalRecords?:number|string;tables?:{fields?:string[];data?:unknown[][];totalCount?:number|string}[]};
export function tpexReportEnvelope(raw:TpexReport){
 if(Array.isArray(raw?.tables)||!Array.isArray(raw?.aaData))return raw;
 if(!Array.isArray(raw.fields)||raw.fields.length!==24||raw.iTotalRecords===undefined)throw Error('TPEX_HISTORY_SCHEMA_INVALID');
 return {...raw,tables:[{fields:raw.fields,data:raw.aaData,totalCount:raw.iTotalRecords}]};
}
export function parseTpex(rows: any[] | any): NormalizedInstitutional[] {
  if (!Array.isArray(rows)) {
    const report=tpexReportEnvelope(rows), table=report?.tables?.[0];
    if(report?.stat!=='ok'||!table||!Array.isArray(table.data))throw Error('TPEX_HISTORY_SCHEMA_INVALID');
    // Official dailyTrade CSV grouped headers verified against the JSON 24-column layout.
    if(table.fields?.length!==24||table.fields[0]!=='代號'||table.fields[23]!=='三大法人買賣超股數合計')throw Error('TPEX_HISTORY_COLUMNS_CHANGED');
    rows=table.data.filter((r:any[])=>r.length===24&&r.slice(2).every(v=>/^-?\d+$/.test(clean(v)))&&num(r[8])-num(r[9])===num(r[10])&&num(r[11])-num(r[12])===num(r[13])&&num(r[20])-num(r[21])===num(r[22])&&num(r[10])+num(r[13])+num(r[22])===num(r[23])).map((r:any[])=>({
      Date:report.date,Code:r[0],Name:r[1],
      'ForeignInvestors-Difference':r[10],
      'Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Total Buy':r[8],
      'Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Total Sell':r[9],
      'InvestmentTrust-Difference':r[13],'SecuritiesInvestmentTrustCompanies-TotalBuy':r[11],'SecuritiesInvestmentTrustCompanies-TotalSell':r[12],
      'Dealers-Difference':r[22],'Dealers-TotalBuy':r[20],'Dealers-TotalSell':r[21],TotalDifference:r[23],
      _historical:true
    }));
  }
  return (Array.isArray(rows) ? rows : [])
    .map((r: any) => {
      const id = clean(
        get(
          r,
          "SecuritiesCompanyCode",
          "SecuritiesCode",
          "Code",
          "公司代號",
          "證券代號",
        ),
      );
      const name = clean(
        get(
          r,
          "CompanyName",
          "SecuritiesCompanyName",
          "Name",
          "公司名稱",
          "證券名稱",
        ),
      );
      const date = iso(get(r, "Date", "TradingDate", "日期", "DateOfTrading"));
      const foreignRaw = get(
        r,
        "Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference",
        "ForeignInvestorsincludeMainlandAreaInvestors(ForeignDealersexcluded)-Difference",
        "ForeignInvestors-Difference",
        "Foreign Investors-Difference",
      );
      const trustRaw = get(
        r,
        "SecuritiesInvestmentTrustCompanies-Difference",
        "Securities Investment Trust Companies-Difference",
        "InvestmentTrust-Difference",
      );
      const dealerRaw = get(r, "Dealers-Difference", "Dealer-Difference");
      const complete = [foreignRaw, trustRaw, dealerRaw].every(
        (v) => clean(v) !== "" && /^-?\d+(?:\.\d+)?$/.test(clean(v)),
      );
      const foreign = num(foreignRaw);
      const trust = num(trustRaw);
      const dealer = num(dealerRaw);
      const total =
        num(get(r, "TotalDifference", "Total-Difference")) ||
        foreign + trust + dealer;
      return {
        date,
        id,
        name,
        foreign,
        trust,
        dealer,
        total,
        source: r._historical ? "TPEx 官方 dailyTrade" : "TPEx 三大法人 OpenAPI",
        market: "上櫃" as const,
        _complete: complete,
        foreignBuy: num(
          get(
            r,
            "Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Total Buy",
            "ForeignInvestorsincludeMainlandAreaInvestors(ForeignDealersexcluded)-TotalBuy",
          ),
        ),
        foreignSell: num(
          get(
            r,
            "Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Total Sell",
            "ForeignInvestorsincludeMainlandAreaInvestors(ForeignDealersexcluded)-TotalSell",
          ),
        ),
        trustBuy: num(
          get(
            r,
            "SecuritiesInvestmentTrustCompanies-TotalBuy",
            "Securities Investment Trust Companies-Total Buy",
          ),
        ),
        trustSell: num(
          get(
            r,
            "SecuritiesInvestmentTrustCompanies-TotalSell",
            "Securities Investment Trust Companies-Total Sell",
          ),
        ),
        dealerBuy: num(get(r, "Dealers-TotalBuy", "Dealers-Total Buy")),
        dealerSell: num(get(r, "Dealers-TotalSell", "Dealers-Total Sell")),
      };
    })
    .filter((r) => /^\d{4,6}$/.test(r.id) && (r as any)._complete)
    .map(({ _complete, ...r }: any) => r);
}

export function toChipRows(rows: NormalizedInstitutional[], id: string) {
  const r = rows.find((x) => x.id === id);
  if (!r) return [];
  const mk = (
    name: string,
    buy: number | undefined,
    sell: number | undefined,
    net: number,
  ) => ({
    date: r.date,
    name,
    buy: buy ?? Math.max(net, 0),
    sell: sell ?? Math.max(-net, 0),
    stock_id: id,
    source:r.source,
    // Official total includes foreign-dealer activity; retain aggregate identity
    // for the canonical anomaly layer without altering existing display fields.
    ...(name==='Foreign_Investor'?{canonicalForeignNet:r.total-r.trust-r.dealer}:{}),
  });
  return [
    mk("Foreign_Investor", r.foreignBuy, r.foreignSell, r.foreign),
    mk("Foreign_Dealer", 0, 0, 0),
    mk("Investment_Trust", r.trustBuy, r.trustSell, r.trust),
    mk("Dealer_self", r.dealerBuy, r.dealerSell, r.dealer),
    mk("Dealer_Hedging", 0, 0, 0),
  ];
}
