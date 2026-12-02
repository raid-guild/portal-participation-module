'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'

import type { LeaderboardEntry } from '@/lib/leaderboard/service'

type Props = { initialRows: LeaderboardEntry[]; initialOptIn: { displayName: string } | null; initialOwnAmountMinor: number; isMember: boolean; periodKey: string }

export function MemberLeaderboard({ initialRows, initialOptIn, initialOwnAmountMinor, isMember, periodKey }: Props) {
  const [rows, setRows] = useState(initialRows)
  const [optIn, setOptIn] = useState(initialOptIn)
  const [ownAmountMinor, setOwnAmountMinor] = useState(initialOwnAmountMinor)
  const [name, setName] = useState(initialOptIn?.displayName ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refreshGeneration = useRef(0)
  const mutating = useRef(false)

  const refresh = useCallback(async () => {
    if (!isMember || mutating.current) return
    const generation = ++refreshGeneration.current
    try {
      const response = await fetch('/api/leaderboard', { cache: 'no-store' })
      if (!response.ok) { if (generation === refreshGeneration.current) setRows([]); return }
      const data = await response.json() as { periodKey: string; rows: LeaderboardEntry[]; optIn: { displayName: string } | null; ownAmountMinor: number }
      if (generation !== refreshGeneration.current) return
      if (data.periodKey !== periodKey) { window.location.reload(); return }
      setRows(data.rows)
      setOptIn(data.optIn)
      setOwnAmountMinor(data.ownAmountMinor)
    } catch { if (generation === refreshGeneration.current) setError('Could not refresh the leaderboard. Try reloading.') }
  }, [isMember, periodKey])

  useEffect(() => {
    if (!isMember) return
    const onFocus = () => { if (new Date().toISOString().slice(0, 7) !== periodKey) window.location.reload(); else void refresh() }
    window.addEventListener('focus', onFocus)
    const timer = window.setInterval(onFocus, 60_000)
    return () => { window.removeEventListener('focus', onFocus); window.clearInterval(timer) }
  }, [isMember, periodKey, refresh])

  async function updateConsent(method: 'POST' | 'DELETE') {
    setBusy(true)
    mutating.current = true
    setError('')
    ++refreshGeneration.current
    try {
      const response = await fetch('/api/leaderboard', { method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(method === 'POST' ? { name, periodKey } : { periodKey }), cache: 'no-store' })
      if (!response.ok) {
        if (response.status === 409) { window.location.reload(); return }
        const data = await response.json() as { error?: string }
        throw new Error(data.error ?? 'Could not update your preference.')
      }
      if (method === 'DELETE') { setOptIn(null); setRows([]) }
      mutating.current = false
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update your preference.') }
    finally { mutating.current = false; setBusy(false) }
  }

  return <main className="leaderboard-page">
    <Link className="text-action" href="/" prefetch={false}>← Dashboard</Link>
    <div className="leaderboard-intro"><h1>Member contributions</h1><p>{periodKey} · Cleared contributions counted up to $200 per member.</p></div>
    {!isMember ? <section className="section-card"><h2>Verified members only</h2><p>This board is available to members with a currently verified Gnosis wallet and at least 100 RG shares.</p>
      {optIn ? <div className="leaderboard-consent"><p>Your earlier opt-in remains on file for this month. You can remove it now, even though your membership cannot be verified.</p><button disabled={busy} onClick={() => void updateConsent('DELETE')}>Opt out</button></div> : null}</section>
    : <>
      <section className="section-card leaderboard-consent"><h2>Your visibility</h2><p>Off by default. Opt in to show only your chosen name and counted amount to other verified members this month. Consent resets next month.</p>
        {optIn ? <div><p>Visible as <strong>{optIn.displayName}</strong> with <strong>${(ownAmountMinor / 100).toFixed(2)}</strong> counted this month{ownAmountMinor === 0 ? ' (you will appear after a contribution clears)' : ''}.</p><button disabled={busy} onClick={() => void updateConsent('DELETE')}>Opt out for this month</button></div>
          : <div className="leaderboard-consent__form"><label htmlFor="leaderboard-name">Name shown to members</label><input id="leaderboard-name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Name to show to members" /><p>Your name and ${(ownAmountMinor / 100).toFixed(2)} counted this month would be shown after a contribution clears.</p><button disabled={busy} onClick={() => void updateConsent('POST')}>Opt in for this month</button></div>}
      </section>
      <section className="section-card leaderboard-board"><h2>This month</h2><p>Only members who opted in and have cleared contributions appear. Pending payments are excluded. Ties share a rank.</p>
        {rows.length ? <ol>{rows.map((row, index) => <li key={index}><span>{row.rank}</span><strong>{row.name}</strong><span>${(row.amountMinor / 100).toFixed(2)}</span></li>)}</ol>
          : <p>No opted-in, cleared contributions yet.</p>}
      </section>
    </>}
    {error ? <p role="alert">{error}</p> : null}
  </main>
}
