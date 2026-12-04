import { closeDatabase } from '../src/lib/db/client'
import { publicMembershipRefreshError } from '../src/lib/dao/membership-errors'
import { coordinatedMembershipRefresh } from '../src/lib/dao/automatic-membership'

async function main() {
  const actor = process.argv[2]?.trim() || 'ops:cli'
  const result = await coordinatedMembershipRefresh(actor)
  if (!result) throw new Error('A DAO membership refresh is already running.')
  console.log(JSON.stringify({ ...result, blockNumber: result.blockNumber.toString() }, null, 2))
}

void main()
  .catch((error) => {
    console.error(publicMembershipRefreshError(error))
    process.exitCode = 1
  })
  .finally(closeDatabase)
