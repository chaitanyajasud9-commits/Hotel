import type { Transaction } from 'mssql';
import { sql } from '../db';

export async function assignAvailableWaiter(
  transaction: Transaction,
  tenantId: string,
  dataSpace: string,
  tableId: string,
): Promise<string | null> {
  const currentAssignment = await new sql.Request(transaction)
    .input('tenantId', sql.UniqueIdentifier, tenantId)
    .input('dataSpace', sql.UniqueIdentifier, dataSpace)
    .input('tableId', sql.UniqueIdentifier, tableId)
    .query(`SELECT TOP 1 o.WaiterId AS waiterId
            FROM dbo.Orders o WITH (UPDLOCK, HOLDLOCK)
            WHERE o.TenantId = @tenantId AND o.DataSpace = @dataSpace AND o.TableId = @tableId
              AND o.WaiterId IS NOT NULL AND o.Status NOT IN (N'Completed', N'Cancelled')
            ORDER BY o.CreatedAt`);
  if (currentAssignment.recordset[0]) return currentAssignment.recordset[0].waiterId;

  const availableWaiter = await new sql.Request(transaction)
    .input('tenantId', sql.UniqueIdentifier, tenantId)
    .input('dataSpace', sql.UniqueIdentifier, dataSpace)
    .query(`SELECT TOP 1 u.UserId AS waiterId
            FROM dbo.Users u WITH (UPDLOCK, HOLDLOCK)
            INNER JOIN dbo.UserBranches ub
              ON ub.UserId = u.UserId AND ub.TenantId = @tenantId AND ub.DataSpace = @dataSpace
            INNER JOIN dbo.UserRoles ur ON ur.UserId = u.UserId
            INNER JOIN dbo.Roles r ON r.RoleId = ur.RoleId AND r.Name = N'Waiter'
            WHERE u.TenantId = @tenantId AND u.IsActive = 1
              AND NOT EXISTS (
                SELECT 1 FROM dbo.Orders o
                WHERE o.TenantId = @tenantId AND o.DataSpace = @dataSpace
                  AND o.WaiterId = u.UserId AND o.Status NOT IN (N'Completed', N'Cancelled')
              )
            ORDER BY u.UserId`);
  return availableWaiter.recordset[0]?.waiterId ?? null;
}

export async function syncOccupiedTable(
  transaction: Transaction,
  tenantId: string,
  dataSpace: string,
  tableId: string,
): Promise<void> {
  await new sql.Request(transaction)
    .input('tenantId', sql.UniqueIdentifier, tenantId)
    .input('dataSpace', sql.UniqueIdentifier, dataSpace)
    .input('tableId', sql.UniqueIdentifier, tableId)
    .query(`UPDATE t
            SET Status = CASE WHEN EXISTS (
              SELECT 1 FROM dbo.Orders o
              WHERE o.TenantId = @tenantId AND o.DataSpace = @dataSpace AND o.TableId = @tableId
                AND o.Status NOT IN (N'Completed', N'Cancelled')
            ) THEN N'Occupied' ELSE N'Available' END
            FROM dbo.RestaurantTables t
            WHERE t.TableId = @tableId AND t.TenantId = @tenantId AND t.DataSpace = @dataSpace
              AND t.Status = N'Occupied'`);
}
