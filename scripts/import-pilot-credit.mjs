// One-off operator import. Supply private inputs on stdin; never put member evidence in source control.
import { createHash } from 'node:crypto'
import pg from 'pg'

const input = JSON.parse(await new Promise((resolve, reject) => {
  let data = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => { data += chunk })
  process.stdin.on('end', () => resolve(data))
  process.stdin.on('error', reject)
}))

const txHash = String(input.transactionHash ?? '').toLowerCase()
const expectedSender = String(input.expectedSender ?? '').toLowerCase()
const adminPortalUserId = String(input.authorizedByPortalUserId ?? '')
const expectedPortalUserId = String(input.expectedPortalUserId ?? '')
const expectedMinedAt = String(input.expectedMinedAt ?? '')
const expectedBlockNumber = String(input.expectedBlockNumber ?? '')
const expectedBlockHash = String(input.expectedBlockHash ?? '').toLowerCase()
if (!/^0x[0-9a-f]{64}$/.test(txHash) || !/^0x[0-9a-f]{40}$/.test(expectedSender) ||
  !/^\d+$/.test(adminPortalUserId) || !/^\d+$/.test(expectedPortalUserId) ||
  !/^2026-11-\d\dT\d\d:\d\d:\d\d\.\d\d\dZ$/.test(expectedMinedAt) ||
  !/^\d+$/.test(expectedBlockNumber) || !/^0x[0-9a-f]{64}$/.test(expectedBlockHash) ||
  !process.env.DATABASE_URL) throw new Error('Expected exact receipt, sender, beneficiary, admin, and database URL.')

const token = '0xe91d153e0b41518a2ce8dd3d7944fa863463a97d'
const treasury = '0x181ebdb03cb4b54f4020622f1b0eacd67a8c63ac'
const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const amountAtomic = 20n * 10n ** 18n
const rpcUrl = process.env.GNOSIS_CHAIN_RPC_URL || 'https://rpc.gnosischain.com'
async function rpc(method, params) {
  const response = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`Gnosis RPC failed: ${response.status}`)
  const result = await response.json()
  if (result.error || !result.result) throw new Error(`Gnosis RPC ${method} returned no result`)
  return result.result
}
const [receipt, tx, headHex, chainId] = await Promise.all([
  rpc('eth_getTransactionReceipt', [txHash]), rpc('eth_getTransactionByHash', [txHash]), rpc('eth_blockNumber', []), rpc('eth_chainId', []),
])
if (BigInt(chainId) !== 100n || receipt.status !== '0x1' || receipt.transactionHash.toLowerCase() !== txHash || tx.hash.toLowerCase() !== txHash ||
  tx.from.toLowerCase() !== expectedSender || BigInt(headHex) - BigInt(receipt.blockNumber) < 12n) throw new Error('Receipt, sender, or finality mismatch.')
const block = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false])
if (block.hash.toLowerCase() !== receipt.blockHash.toLowerCase() || tx.blockHash.toLowerCase() !== block.hash.toLowerCase()) throw new Error('Noncanonical receipt block.')
const minedAt = new Date(Number(BigInt(block.timestamp) * 1000n)).toISOString()
if (minedAt !== expectedMinedAt || BigInt(receipt.blockNumber).toString() !== expectedBlockNumber ||
  block.hash.toLowerCase() !== expectedBlockHash) throw new Error('Receipt does not match independently pinned block evidence.')
const logs = receipt.logs.filter((log) => log.address.toLowerCase() === token && log.topics?.[0]?.toLowerCase() === transferTopic &&
  `0x${log.topics[1]?.slice(-40).toLowerCase()}` === expectedSender &&
  `0x${log.topics[2]?.slice(-40).toLowerCase()}` === treasury && BigInt(log.data) === amountAtomic)
if (logs.length !== 1) throw new Error('Receipt must have exactly one matching 20 wxDAI Transfer to treasury.')
const logIndex = Number(BigInt(logs[0].logIndex))
const reason = 'Early pilot November receipt credited to December at admin direction.'
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
const db = await pool.connect()
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
}
try {
  await db.query('BEGIN')
  const { rows: wallets } = await db.query(`select w.id as wallet_id, w.user_id, u.portal_user_id from wallet_links w join users u on u.id=w.user_id
    where w.chain_id=100 and lower(w.address)=$1 and w.verified_at is not null and w.revoked_at is null`, [expectedSender])
  if (wallets.length !== 1) throw new Error('Sender must resolve to exactly one actively verified Portal wallet.')
  const wallet = wallets[0]
  if (wallet.portal_user_id !== expectedPortalUserId) throw new Error('Verified sender does not belong to the expected Portal member.')
  const { rows: [admin] } = await db.query(`select u.id from users u join app_role_assignments r on r.user_id=u.id
    where u.portal_user_id=$1 and r.role='participation_app_admin'`, [adminPortalUserId])
  if (!admin) throw new Error('Authorizing Portal user lacks explicit Participation admin role.')
  const { rows: [existing] } = await db.query('select id, transaction_hash, user_id from member_pilot_credits where accounting_period_key=$1', ['2026-12'])
  if (existing) {
    if (existing.transaction_hash !== txHash || existing.user_id !== wallet.user_id) throw new Error('A different pilot credit already occupies December.')
    await db.query('COMMIT')
    console.log(JSON.stringify({ status: 'already_imported', creditId: existing.id, portalUserId: wallet.portal_user_id }))
  } else {
    const { rows: duplicates } = await db.query(`select 1 from payments where chain_id=100 and lower(transaction_hash)=$1
      union all select 1 from payment_observations where chain_id=100 and lower(transaction_hash)=$1
      union all select 1 from issuance_review_snapshots where payload::text ilike $2 limit 1`, [txHash, `%${txHash}%`])
    if (duplicates.length) throw new Error('Receipt already recorded in payment or frozen issuance evidence.')
    const evidence = { chainId: 100, transactionHash: txHash, senderAddress: expectedSender, recipientAddress: treasury,
      tokenAddress: token, blockNumber: BigInt(receipt.blockNumber).toString(), blockHash: block.hash.toLowerCase(),
      transferLogIndex: logIndex, minedAt, accountingPeriodKey: '2026-12', amountMinor: 2000,
      userId: wallet.user_id, walletLinkId: wallet.wallet_id, authorizedByUserId: admin.id, reason }
    const evidenceHash = createHash('sha256').update(canonical(evidence)).digest('hex')
    const { rows: [inserted] } = await db.query(`insert into member_pilot_credits
      (user_id, authorized_by_user_id, wallet_link_id, chain_id, transaction_hash, sender_address, recipient_address, token_address,
       block_number, block_hash, transfer_log_index, mined_at, accounting_period_key, amount_minor, reason, evidence_sha256)
      values ($1,$2,$3,100,$4,$5,$6,$7,$8,$9,$10,$11,'2026-12',2000,$12,$13) returning id`,
      [wallet.user_id, admin.id, wallet.wallet_id, txHash, expectedSender, treasury, token,
        BigInt(receipt.blockNumber).toString(), block.hash.toLowerCase(), logIndex, minedAt, reason, evidenceHash])
    await db.query('COMMIT')
    console.log(JSON.stringify({ status: 'imported', creditId: inserted.id, portalUserId: wallet.portal_user_id, accountingPeriodKey: '2026-12' }))
  }
} catch (error) {
  await db.query('ROLLBACK')
  throw error
} finally {
  db.release()
  await pool.end()
}
