import { decodeFunctionResult, encodeFunctionData, formatUnits, getAddress, parseAbi } from 'viem'

const balanceAbi = parseAbi(['function balanceOf(address owner) view returns (uint256)'])

export type WalletReader = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
}

export class WxdaiPreflightError extends Error {}

export async function preflightWxdaiTransfer(provider: WalletReader, input: {
  expectedSender: string; tokenAddress: string; amountAtomic: string; expiresAt: string
}) {
  const expiry = Date.parse(input.expiresAt)
  if (!Number.isFinite(expiry) || Date.now() >= expiry) throw new WxdaiPreflightError('This quote expired. Prepare a fresh transfer.')
  const chain = await provider.request({ method: 'eth_chainId' })
  if (chain !== '0x64') throw new WxdaiPreflightError('Switch your wallet to Gnosis Chain before sending.')
  const accounts = await provider.request({ method: 'eth_accounts' })
  if (!Array.isArray(accounts) || typeof accounts[0] !== 'string' ||
    getAddress(accounts[0]) !== getAddress(input.expectedSender)) {
    throw new WxdaiPreflightError('Connect the Portal-verified Gnosis wallet before sending.')
  }
  const raw = await provider.request({ method: 'eth_call', params: [{
    to: getAddress(input.tokenAddress),
    data: encodeFunctionData({ abi: balanceAbi, functionName: 'balanceOf', args: [getAddress(input.expectedSender)] }),
  }, 'latest'] })
  if (typeof raw !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(raw)) throw new WxdaiPreflightError('Could not verify your wxDAI balance. No transfer was submitted.')
  const balance = decodeFunctionResult({ abi: balanceAbi, functionName: 'balanceOf', data: raw as `0x${string}` })
  const required = BigInt(input.amountAtomic)
  if (balance < required) throw new WxdaiPreflightError(
    `This quote needs ${formatUnits(required, 18)} wxDAI; your wallet has ${formatUnits(balance, 18)} wxDAI. Native xDAI is separate. Wrap xDAI on Gnosis and keep some xDAI for gas.`,
  )
  return balance
}
