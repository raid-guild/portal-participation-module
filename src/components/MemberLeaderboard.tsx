'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { LeaderboardEntry } from '@/lib/leaderboard/service'

type Props = { initialRows: LeaderboardEntry[]; isMember: boolean; periodKey: string }

export function MemberLeaderboard({ initialRows, isMember, periodKey }: Props) {
  const [rows, setRows] = useState(initialRows)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    if (!isMember) return
    try {
      const response = await fetch('/api/leaderboard', { cache: 'no-store' })
      if (!response.ok) { setRows([]); setError('Membership could not be verified.'); return }
      const data = await response.json() as { periodKey: string; rows: LeaderboardEntry[] }
      if (data.periodKey !== periodKey) { window.location.reload(); return }
      setRows(data.rows)
      setError('')
    } catch { setError('Could not refresh the leaderboard. Try reloading.') }
  }, [isMember, periodKey])
  useEffect(() => {
    if (!isMember) return
    const onFocus = () => { if (new Date().toISOString().slice(0, 7) !== periodKey) window.location.reload(); else void refresh() }
    window.addEventListener('focus', onFocus)
    const timer = window.setInterval(onFocus, 60_000)
    return () => { window.removeEventListener('focus', onFocus); window.clearInterval(timer) }
  }, [isMember, periodKey, refresh])
  return <main className="leaderboard-page">
    <Link className="text-action" href="/" prefetch={false}>← Dashboard</Link>
    <div className="leaderboard-intro"><h1>Member contributions</h1><p>{periodKey} · Verified contributions credited to this month, up to $200 per member.</p></div>
    {!isMember ? <section className="section-card"><h2>Verified members only</h2><p>This board is available to members with a currently verified Gnosis wallet and at least 100 RG shares.</p></section>
      : <section className="section-card leaderboard-board"><h2>This month</h2><p>Contributions appear after payment verification, before separate month-end treasury settlement and DAO share review. Ties share a rank. Payment details are private.</p>
        {rows.length ? <ol>{rows.map((row, index) => <li key={index}><span>{row.rank}</span><strong>{row.name}</strong><span>${(row.amountMinor / 100).toFixed(2)}</span></li>)}</ol>
          : <p>No verified member contributions this month yet.</p>}
      </section>}
    {error ? <p role="alert">{error}</p> : null}
  </main>
}
