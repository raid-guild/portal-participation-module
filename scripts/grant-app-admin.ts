import { eq } from 'drizzle-orm'

import { PARTICIPATION_APP_ADMIN_ROLE } from '../src/lib/admin/role'
import { closeDatabase, getDatabase } from '../src/lib/db/client'
import { appRoleAssignments, auditEvents, users } from '../src/lib/db/schema'

async function main() {
  const portalUserId = process.argv[2]?.trim()
  const assignedBy = process.argv[3]?.trim()
  if (!portalUserId || !assignedBy) {
    throw new Error('Usage: pnpm admin:grant <portal-user-id> <assigned-by>')
  }

  const database = getDatabase()
  const [user] = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.portalUserId, portalUserId))
    .limit(1)
  if (!user) throw new Error('Portal user has not launched the participation module yet.')

  await database.transaction(async (transaction) => {
    await transaction
      .insert(appRoleAssignments)
      .values({ assignedBy, role: PARTICIPATION_APP_ADMIN_ROLE, userId: user.id })
      .onConflictDoNothing()
    await transaction.insert(auditEvents).values({
      action: 'app_role.granted',
      actorId: assignedBy,
      actorType: 'operator',
      details: { role: PARTICIPATION_APP_ADMIN_ROLE },
      entityId: user.id,
      entityType: 'user',
    })
  })
  console.log(`Granted ${PARTICIPATION_APP_ADMIN_ROLE} to Portal user ${portalUserId}.`)
}

void main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(closeDatabase)
