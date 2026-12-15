USE [RestaurantSaaS];
GO

SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @activeBranchCount INT;
DECLARE @tenantId UNIQUEIDENTIFIER;
DECLARE @dataSpace UNIQUEIDENTIFIER;

SELECT @activeBranchCount = COUNT(*)
FROM dbo.Branches
WHERE IsActive = 1;

IF @activeBranchCount <> 1
BEGIN
    THROW 51000, 'Demo table seeding requires exactly one active branch.', 1;
END;

SELECT TOP (1) @tenantId = TenantId, @dataSpace = DataSpace
FROM dbo.Branches
WHERE IsActive = 1;

BEGIN TRANSACTION;

IF EXISTS (
    SELECT 1
    FROM dbo.RestaurantTables
    WHERE TenantId = @tenantId AND DataSpace = @dataSpace
)
BEGIN
    COMMIT TRANSACTION;
    PRINT 'Demo tables were not inserted because the branch already has tables.';
    RETURN;
END;

INSERT dbo.RestaurantTables (TenantId, DataSpace, TableNumber, Capacity)
VALUES
    (@tenantId, @dataSpace, N'Demo 01', 2),
    (@tenantId, @dataSpace, N'Demo 02', 4),
    (@tenantId, @dataSpace, N'Demo 03', 6);

COMMIT TRANSACTION;
PRINT 'Inserted three demo tables into the only active branch.';
