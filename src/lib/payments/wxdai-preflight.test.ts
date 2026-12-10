import { encodeFunctionResult, parseAbi } from 'viem'
import { describe, expect, it, vi } from 'vitest'
import { preflightWxdaiTransfer } from './wxdai-preflight'

const abi = parseAbi(['function balanceOf(address owner) view returns (uint256)'])
const sender = '0x1111111111111111111111111111111111111111'
const input = { expectedSender: sender, tokenAddress: '0x2222222222222222222222222222222222222222',
  amountAtomic: String(20n * 10n ** 18n), expiresAt: '2099-01-01T00:00:00.000Z' }
function provider(balance: bigint) {
  const request = vi.fn(async ({ method }: { method: string }) => method === 'eth_chainId' ? '0x64'
    : method === 'eth_accounts' ? [sender] : encodeFunctionResult({ abi, functionName: 'balanceOf', result: balance }))
  return { request }
}

describe('wxDAI preflight', () => {
  it('allows an exact wxDAI balance', async () => {
    const wallet = provider(20n * 10n ** 18n)
    await expect(preflightWxdaiTransfer(wallet, input)).resolves.toBe(20n * 10n ** 18n)
    expect(wallet.request.mock.calls.map(([arg]) => arg.method)).toEqual(['eth_chainId', 'eth_accounts', 'eth_call'])
  })
  it('blocks a wallet with native xDAI but no wxDAI, or one wei less than the quote', async () => {
    await expect(preflightWxdaiTransfer(provider(0n), input)).rejects.toThrow('0 wxDAI')
    await expect(preflightWxdaiTransfer(provider(20n * 10n ** 18n - 1n), input)).rejects.toThrow('needs 20 wxDAI')
  })
  it('fails closed on wrong network, wallet, expired quote, and malformed token response', async () => {
    await expect(preflightWxdaiTransfer({ request: async () => '0x1' }, input)).rejects.toThrow('Gnosis')
    await expect(preflightWxdaiTransfer({ request: async ({ method }) => method === 'eth_chainId' ? '0x64' : [] }, input)).rejects.toThrow('Portal-verified')
    await expect(preflightWxdaiTransfer(provider(50n), { ...input, expiresAt: '2000-01-01T00:00:00Z' })).rejects.toThrow('expired')
    await expect(preflightWxdaiTransfer({ request: async ({ method }) => method === 'eth_chainId' ? '0x64' : method === 'eth_accounts' ? [sender] : '0x' }, input)).rejects.toThrow('Could not verify')
  })
})
