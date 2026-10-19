import {withLockedApi} from '@/lib/locked-request-access';
import { NextRequest, NextResponse } from 'next/server';
import { fetchInstitutionalWithFallback } from '@/lib/market-data';

export const dynamic = 'force-dynamic';

async function GETImpl(req: NextRequest) {
  const symbol = (req.nextUrl.searchParams.get('symbol') ?? '').trim();
  const market = (req.nextUrl.searchParams.get('market') ?? 'TWSE') as 'TWSE' | 'TPEx';

  if (!/^\d{4,6}[A-Z]?$/.test(symbol)) {
    return NextResponse.json({ error: 'invalid symbol' }, { status: 400 });
  }
  if (!['TWSE', 'TPEx'].includes(market)) {
    return NextResponse.json({ error: 'invalid market' }, { status: 400 });
  }

  try {
    const data = await fetchInstitutionalWithFallback(symbol, market);
    if (!data) {
      return NextResponse.json({
        symbol,
        market,
        data: null,
        status: 'unavailable',
        message: market === 'TPEx' ? 'TPEx adapter pending verified public endpoint' : 'No recent institutional record found'
      });
    }
    return NextResponse.json({ symbol, market, data, status: data.status });
  } catch (error) {
    return NextResponse.json({
      symbol,
      market,
      data: null,
      status: 'unavailable',
      message: error instanceof Error ? error.message : 'unknown error'
    }, { status: 502 });
  }
}

export const GET=withLockedApi(GETImpl);
