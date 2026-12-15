IF DB_ID(N'RestaurantSaaS') IS NULL
BEGIN
    EXEC(N'CREATE DATABASE [RestaurantSaaS]');
END
GO
ALTER DATABASE [RestaurantSaaS] SET AUTO_CLOSE OFF;
GO
USE [RestaurantSaaS];
GO

IF OBJECT_ID(N'dbo.Tenants', N'U') IS NULL
BEGIN
CREATE TABLE dbo.Tenants (
    TenantId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Tenants_Id DEFAULT NEWSEQUENTIALID(),
    BusinessName NVARCHAR(160) NOT NULL,
    Status NVARCHAR(20) NOT NULL CONSTRAINT DF_Tenants_Status DEFAULT N'Active',
    TrialEndsAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Tenants_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Tenants PRIMARY KEY (TenantId),
    CONSTRAINT CK_Tenants_Status CHECK (Status IN (N'Active', N'Suspended', N'Cancelled'))
);

CREATE TABLE dbo.Roles (
    RoleId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Roles PRIMARY KEY,
    Name NVARCHAR(40) NOT NULL CONSTRAINT UQ_Roles_Name UNIQUE
);

CREATE TABLE dbo.Users (
    UserId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Users_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NULL,
    FullName NVARCHAR(160) NOT NULL,
    Email NVARCHAR(320) NOT NULL,
    Mobile NVARCHAR(32) NULL,
    PasswordHash NVARCHAR(100) NOT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_Users_Active DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Users_Created DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_Users_Updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Users PRIMARY KEY (UserId),
    CONSTRAINT UQ_Users_Email UNIQUE (Email),
    CONSTRAINT UQ_Users_IdTenant UNIQUE (UserId, TenantId),
    CONSTRAINT FK_Users_Tenant FOREIGN KEY (TenantId) REFERENCES dbo.Tenants(TenantId)
);

CREATE TABLE dbo.UserRoles (
    UserId UNIQUEIDENTIFIER NOT NULL,
    RoleId INT NOT NULL,
    CONSTRAINT PK_UserRoles PRIMARY KEY (UserId, RoleId),
    CONSTRAINT FK_UserRoles_User FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
    CONSTRAINT FK_UserRoles_Role FOREIGN KEY (RoleId) REFERENCES dbo.Roles(RoleId)
);

CREATE TABLE dbo.Branches (
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Branches_Id DEFAULT NEWSEQUENTIALID(),
    Name NVARCHAR(160) NOT NULL,
    Address NVARCHAR(400) NULL,
    Phone NVARCHAR(32) NULL,
    CurrencyCode CHAR(3) NOT NULL CONSTRAINT DF_Branches_Currency DEFAULT 'INR',
    TimeZone NVARCHAR(80) NOT NULL CONSTRAINT DF_Branches_TimeZone DEFAULT N'UTC',
    IsActive BIT NOT NULL CONSTRAINT DF_Branches_Active DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Branches_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Branches PRIMARY KEY (TenantId, DataSpace),
    CONSTRAINT UQ_Branches_IdTenant UNIQUE (DataSpace, TenantId),
    CONSTRAINT UQ_Branches_DataSpace UNIQUE (DataSpace),
    CONSTRAINT FK_Branches_Tenant FOREIGN KEY (TenantId) REFERENCES dbo.Tenants(TenantId)
);

CREATE TABLE dbo.UserBranches (
    UserId UNIQUEIDENTIFIER NOT NULL,
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    CONSTRAINT PK_UserBranches PRIMARY KEY (UserId, TenantId, DataSpace),
    CONSTRAINT FK_UserBranches_UserTenant FOREIGN KEY (UserId, TenantId) REFERENCES dbo.Users(UserId, TenantId),
    CONSTRAINT FK_UserBranches_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace)
);

CREATE TABLE dbo.RestaurantSettings (
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    TaxRate DECIMAL(5,2) NOT NULL CONSTRAINT DF_Settings_Tax DEFAULT 0,
    ServiceChargeRate DECIMAL(5,2) NOT NULL CONSTRAINT DF_Settings_Service DEFAULT 0,
    ReceiptFooter NVARCHAR(500) NULL,
    ThemeName NVARCHAR(20) NOT NULL CONSTRAINT DF_Settings_Theme DEFAULT N'Thyme',
    ThemePrimary NVARCHAR(7) NOT NULL CONSTRAINT DF_Settings_ThemePrimary DEFAULT N'#244B3A',
    ThemeAccent NVARCHAR(7) NOT NULL CONSTRAINT DF_Settings_ThemeAccent DEFAULT N'#C99A63',
    ThemeBackground NVARCHAR(7) NOT NULL CONSTRAINT DF_Settings_ThemeBackground DEFAULT N'#FAFBF8',
    UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_Settings_Updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_RestaurantSettings PRIMARY KEY (TenantId, DataSpace),
    CONSTRAINT FK_Settings_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace),
    CONSTRAINT CK_Settings_Rates CHECK (TaxRate BETWEEN 0 AND 100 AND ServiceChargeRate BETWEEN 0 AND 100),
    CONSTRAINT CK_Settings_Theme CHECK (ThemeName IN (N'Thyme', N'Aurora', N'Glossy', N'Ocean', N'Sunset', N'Midnight', N'Sunrise', N'Custom')),
    CONSTRAINT CK_Settings_ThemeColors CHECK (
        LEN(ThemePrimary) = 7 AND ThemePrimary LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]' AND
        LEN(ThemeAccent) = 7 AND ThemeAccent LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]' AND
        LEN(ThemeBackground) = 7 AND ThemeBackground LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'
    )
);

CREATE TABLE dbo.SubscriptionPlans (
    PlanId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SubscriptionPlans PRIMARY KEY,
    Name NVARCHAR(60) NOT NULL CONSTRAINT UQ_SubscriptionPlans_Name UNIQUE,
    MonthlyPrice DECIMAL(18,2) NOT NULL,
    MaxBranches INT NOT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_Plans_Active DEFAULT 1,
    CONSTRAINT CK_Plans_Price CHECK (MonthlyPrice >= 0),
    CONSTRAINT CK_Plans_Branches CHECK (MaxBranches > 0)
);

CREATE TABLE dbo.Subscriptions (
    SubscriptionId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Subscriptions_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    PlanId INT NOT NULL,
    Status NVARCHAR(20) NOT NULL CONSTRAINT DF_Subscriptions_Status DEFAULT N'Trial',
    StartsAt DATETIME2 NOT NULL CONSTRAINT DF_Subscriptions_Start DEFAULT SYSUTCDATETIME(),
    EndsAt DATETIME2 NULL,
    CONSTRAINT PK_Subscriptions PRIMARY KEY (SubscriptionId),
    CONSTRAINT FK_Subscriptions_Tenant FOREIGN KEY (TenantId) REFERENCES dbo.Tenants(TenantId),
    CONSTRAINT FK_Subscriptions_Plan FOREIGN KEY (PlanId) REFERENCES dbo.SubscriptionPlans(PlanId),
    CONSTRAINT CK_Subscriptions_Status CHECK (Status IN (N'Trial', N'Active', N'PastDue', N'Cancelled'))
);

CREATE TABLE dbo.RefreshTokens (
    RefreshTokenId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_RefreshTokens_Id DEFAULT NEWSEQUENTIALID(),
    UserId UNIQUEIDENTIFIER NOT NULL,
    TokenHash CHAR(64) NOT NULL,
    ExpiresAt DATETIME2 NOT NULL,
    RevokedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_RefreshTokens_Created DEFAULT SYSUTCDATETIME(),
    ReplacedByTokenId UNIQUEIDENTIFIER NULL,
    CONSTRAINT PK_RefreshTokens PRIMARY KEY (RefreshTokenId),
    CONSTRAINT UQ_RefreshTokens_Hash UNIQUE (TokenHash),
    CONSTRAINT FK_RefreshTokens_User FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
    CONSTRAINT FK_RefreshTokens_Replacement FOREIGN KEY (ReplacedByTokenId) REFERENCES dbo.RefreshTokens(RefreshTokenId)
);

CREATE TABLE dbo.PasswordResetTokens (
    ResetTokenId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ResetTokens_Id DEFAULT NEWSEQUENTIALID(),
    UserId UNIQUEIDENTIFIER NOT NULL,
    TokenHash CHAR(64) NOT NULL,
    ExpiresAt DATETIME2 NOT NULL,
    UsedAt DATETIME2 NULL,
    CONSTRAINT PK_PasswordResetTokens PRIMARY KEY (ResetTokenId),
    CONSTRAINT UQ_PasswordResetTokens_Hash UNIQUE (TokenHash),
    CONSTRAINT FK_PasswordResetTokens_User FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId)
);

CREATE TABLE dbo.MenuCategories (
    CategoryId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_MenuCategories_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    Name NVARCHAR(100) NOT NULL,
    SortOrder INT NOT NULL CONSTRAINT DF_MenuCategories_Sort DEFAULT 0,
    IsActive BIT NOT NULL CONSTRAINT DF_MenuCategories_Active DEFAULT 1,
    CONSTRAINT PK_MenuCategories PRIMARY KEY (CategoryId),
    CONSTRAINT UQ_MenuCategories_Scope UNIQUE (CategoryId, TenantId, DataSpace),
    CONSTRAINT UQ_MenuCategories_Name UNIQUE (TenantId, DataSpace, Name),
    CONSTRAINT FK_MenuCategories_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace)
);

CREATE TABLE dbo.MenuItems (
    MenuItemId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_MenuItems_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    CategoryId UNIQUEIDENTIFIER NOT NULL,
    Name NVARCHAR(160) NOT NULL,
    Description NVARCHAR(500) NULL,
    Price DECIMAL(18,2) NOT NULL,
    ImageUrl NVARCHAR(500) NULL,
    IsAvailable BIT NOT NULL CONSTRAINT DF_MenuItems_Available DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_MenuItems_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_MenuItems PRIMARY KEY (MenuItemId),
    CONSTRAINT UQ_MenuItems_Scope UNIQUE (MenuItemId, TenantId, DataSpace),
    CONSTRAINT FK_MenuItems_Category FOREIGN KEY (CategoryId, TenantId, DataSpace) REFERENCES dbo.MenuCategories(CategoryId, TenantId, DataSpace),
    CONSTRAINT CK_MenuItems_Price CHECK (Price >= 0)
);

CREATE TABLE dbo.RestaurantTables (
    TableId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_RestaurantTables_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    TableNumber NVARCHAR(20) NOT NULL,
    Capacity INT NOT NULL CONSTRAINT DF_RestaurantTables_Capacity DEFAULT 2,
    Status NVARCHAR(20) NOT NULL CONSTRAINT DF_RestaurantTables_Status DEFAULT N'Available',
    CONSTRAINT PK_RestaurantTables PRIMARY KEY (TableId),
    CONSTRAINT UQ_RestaurantTables_Scope UNIQUE (TableId, TenantId, DataSpace),
    CONSTRAINT UQ_RestaurantTables_Number UNIQUE (TenantId, DataSpace, TableNumber),
    CONSTRAINT FK_RestaurantTables_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace),
    CONSTRAINT CK_RestaurantTables_Capacity CHECK (Capacity > 0),
    CONSTRAINT CK_RestaurantTables_Status CHECK (Status IN (N'Available', N'Occupied', N'Reserved', N'Unavailable'))
);

CREATE TABLE dbo.Orders (
    OrderId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Orders_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    TableId UNIQUEIDENTIFIER NULL,
    CreatedBy UNIQUEIDENTIFIER NULL,
    CreatedByTenantId UNIQUEIDENTIFIER NULL,
    CreatedByDataSpace UNIQUEIDENTIFIER NULL,
    WaiterId UNIQUEIDENTIFIER NULL,
    OrderNumber BIGINT IDENTITY(1,1) NOT NULL,
    Status NVARCHAR(20) NOT NULL CONSTRAINT DF_Orders_Status DEFAULT N'Pending',
    OrderType NVARCHAR(20) NOT NULL CONSTRAINT DF_Orders_Type DEFAULT N'DineIn',
    Notes NVARCHAR(500) NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Orders_Created DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_Orders_Updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Orders PRIMARY KEY (OrderId),
    CONSTRAINT UQ_Orders_Scope UNIQUE (OrderId, TenantId, DataSpace),
    CONSTRAINT FK_Orders_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace),
    CONSTRAINT FK_Orders_Table FOREIGN KEY (TableId, TenantId, DataSpace) REFERENCES dbo.RestaurantTables(TableId, TenantId, DataSpace),
    CONSTRAINT FK_Orders_Creator FOREIGN KEY (CreatedBy) REFERENCES dbo.Users(UserId),
    CONSTRAINT FK_Orders_CreatorBranch FOREIGN KEY (CreatedBy, CreatedByTenantId, CreatedByDataSpace) REFERENCES dbo.UserBranches(UserId, TenantId, DataSpace),
    CONSTRAINT FK_Orders_WaiterBranch FOREIGN KEY (WaiterId, TenantId, DataSpace) REFERENCES dbo.UserBranches(UserId, TenantId, DataSpace),
    CONSTRAINT CK_Orders_Status CHECK (Status IN (N'Pending', N'Preparing', N'Ready', N'Served', N'Completed', N'Cancelled')),
    CONSTRAINT CK_Orders_Type CHECK (OrderType IN (N'DineIn', N'Takeaway', N'Delivery'))
);

CREATE TABLE dbo.OrderItems (
    OrderItemId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_OrderItems_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    OrderId UNIQUEIDENTIFIER NOT NULL,
    MenuItemId UNIQUEIDENTIFIER NOT NULL,
    Quantity INT NOT NULL,
    UnitPrice DECIMAL(18,2) NOT NULL,
    Notes NVARCHAR(300) NULL,
    CONSTRAINT PK_OrderItems PRIMARY KEY (OrderItemId),
    CONSTRAINT FK_OrderItems_Order FOREIGN KEY (OrderId, TenantId, DataSpace) REFERENCES dbo.Orders(OrderId, TenantId, DataSpace),
    CONSTRAINT FK_OrderItems_MenuItem FOREIGN KEY (MenuItemId, TenantId, DataSpace) REFERENCES dbo.MenuItems(MenuItemId, TenantId, DataSpace),
    CONSTRAINT CK_OrderItems_Quantity CHECK (Quantity > 0),
    CONSTRAINT CK_OrderItems_Price CHECK (UnitPrice >= 0)
);

CREATE TABLE dbo.Bills (
    BillId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Bills_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    OrderId UNIQUEIDENTIFIER NOT NULL,
    Subtotal DECIMAL(18,2) NOT NULL,
    TaxAmount DECIMAL(18,2) NOT NULL CONSTRAINT DF_Bills_Tax DEFAULT 0,
    ServiceCharge DECIMAL(18,2) NOT NULL CONSTRAINT DF_Bills_Service DEFAULT 0,
    Total DECIMAL(18,2) NOT NULL,
    Status NVARCHAR(20) NOT NULL CONSTRAINT DF_Bills_Status DEFAULT N'Unpaid',
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Bills_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Bills PRIMARY KEY (BillId),
    CONSTRAINT UQ_Bills_Order UNIQUE (OrderId, TenantId, DataSpace),
    CONSTRAINT UQ_Bills_Scope UNIQUE (BillId, TenantId, DataSpace),
    CONSTRAINT FK_Bills_Order FOREIGN KEY (OrderId, TenantId, DataSpace) REFERENCES dbo.Orders(OrderId, TenantId, DataSpace),
    CONSTRAINT CK_Bills_Amounts CHECK (Subtotal >= 0 AND TaxAmount >= 0 AND ServiceCharge >= 0 AND Total >= 0),
    CONSTRAINT CK_Bills_Status CHECK (Status IN (N'Unpaid', N'PartiallyPaid', N'Paid', N'Voided'))
);

CREATE TABLE dbo.BillItems (
    BillItemId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_BillItems_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    BillId UNIQUEIDENTIFIER NOT NULL,
    MenuItemId UNIQUEIDENTIFIER NOT NULL,
    Name NVARCHAR(160) NOT NULL,
    Quantity INT NOT NULL,
    UnitPrice DECIMAL(18,2) NOT NULL,
    CONSTRAINT PK_BillItems PRIMARY KEY (BillItemId),
    CONSTRAINT FK_BillItems_Bill FOREIGN KEY (BillId, TenantId, DataSpace) REFERENCES dbo.Bills(BillId, TenantId, DataSpace),
    CONSTRAINT FK_BillItems_MenuItem FOREIGN KEY (MenuItemId, TenantId, DataSpace) REFERENCES dbo.MenuItems(MenuItemId, TenantId, DataSpace),
    CONSTRAINT CK_BillItems_Quantity CHECK (Quantity > 0),
    CONSTRAINT CK_BillItems_Price CHECK (UnitPrice >= 0)
);

CREATE TABLE dbo.Payments (
    PaymentId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Payments_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    BillId UNIQUEIDENTIFIER NOT NULL,
    Amount DECIMAL(18,2) NOT NULL,
    Method NVARCHAR(20) NOT NULL,
    Reference NVARCHAR(120) NULL,
    PaidAt DATETIME2 NOT NULL CONSTRAINT DF_Payments_Paid DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Payments PRIMARY KEY (PaymentId),
    CONSTRAINT FK_Payments_Bill FOREIGN KEY (BillId, TenantId, DataSpace) REFERENCES dbo.Bills(BillId, TenantId, DataSpace),
    CONSTRAINT CK_Payments_Amount CHECK (Amount > 0),
    CONSTRAINT CK_Payments_Method CHECK (Method IN (N'Cash', N'Card', N'Online', N'Other'))
);

CREATE TABLE dbo.Inventory (
    InventoryId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Inventory_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    Name NVARCHAR(160) NOT NULL,
    Unit NVARCHAR(30) NOT NULL,
    Quantity DECIMAL(18,2) NOT NULL CONSTRAINT DF_Inventory_Quantity DEFAULT 0,
    ReorderLevel DECIMAL(18,2) NOT NULL CONSTRAINT DF_Inventory_Reorder DEFAULT 0,
    UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_Inventory_Updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Inventory PRIMARY KEY (InventoryId),
    CONSTRAINT UQ_Inventory_Name UNIQUE (TenantId, DataSpace, Name),
    CONSTRAINT FK_Inventory_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace),
    CONSTRAINT CK_Inventory_Quantity CHECK (Quantity >= 0 AND ReorderLevel >= 0)
);

CREATE TABLE dbo.MenuOffers (
    OfferId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_MenuOffers_Id DEFAULT NEWSEQUENTIALID(),
    TenantId UNIQUEIDENTIFIER NOT NULL,
    DataSpace UNIQUEIDENTIFIER NOT NULL,
    MenuItemId UNIQUEIDENTIFIER NOT NULL,
    Name NVARCHAR(120) NOT NULL,
    DiscountPercent DECIMAL(5,2) NOT NULL,
    StartsAt DATETIME2 NOT NULL,
    EndsAt DATETIME2 NOT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_MenuOffers_Active DEFAULT 1,
    CONSTRAINT PK_MenuOffers PRIMARY KEY (OfferId),
    CONSTRAINT FK_MenuOffers_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace),
    CONSTRAINT FK_MenuOffers_MenuItem FOREIGN KEY (MenuItemId, TenantId, DataSpace) REFERENCES dbo.MenuItems(MenuItemId, TenantId, DataSpace),
    CONSTRAINT CK_MenuOffers_Discount CHECK (DiscountPercent > 0 AND DiscountPercent <= 100),
    CONSTRAINT CK_MenuOffers_Dates CHECK (EndsAt > StartsAt)
);

CREATE TABLE dbo.AuditLogs (
    AuditId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AuditLogs PRIMARY KEY,
    TenantId UNIQUEIDENTIFIER NULL,
    DataSpace UNIQUEIDENTIFIER NULL,
    UserId UNIQUEIDENTIFIER NULL,
    Action NVARCHAR(100) NOT NULL,
    Entity NVARCHAR(100) NOT NULL,
    EntityId NVARCHAR(100) NULL,
    OccurredAt DATETIME2 NOT NULL CONSTRAINT DF_AuditLogs_Occurred DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_AuditLogs_Tenant FOREIGN KEY (TenantId) REFERENCES dbo.Tenants(TenantId),
    CONSTRAINT FK_AuditLogs_Branch FOREIGN KEY (TenantId, DataSpace) REFERENCES dbo.Branches(TenantId, DataSpace),
    CONSTRAINT FK_AuditLogs_User FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId)
);

CREATE INDEX IX_UserBranches_User ON dbo.UserBranches(UserId, TenantId);
CREATE INDEX IX_RefreshTokens_UserActive ON dbo.RefreshTokens(UserId, ExpiresAt) INCLUDE (RevokedAt);
CREATE INDEX IX_MenuItems_BranchCategory ON dbo.MenuItems(TenantId, DataSpace, CategoryId, IsAvailable);
CREATE INDEX IX_Orders_BranchStatusCreated ON dbo.Orders(TenantId, DataSpace, Status, CreatedAt DESC);
CREATE INDEX IX_OrderItems_Order ON dbo.OrderItems(TenantId, DataSpace, OrderId);
CREATE INDEX IX_Payments_Bill ON dbo.Payments(TenantId, DataSpace, BillId);
CREATE INDEX IX_AuditLogs_BranchOccurred ON dbo.AuditLogs(TenantId, DataSpace, OccurredAt DESC);
CREATE INDEX IX_MenuOffers_BranchItemTime ON dbo.MenuOffers(TenantId, DataSpace, MenuItemId, IsActive, StartsAt, EndsAt) INCLUDE (DiscountPercent);
END
GO

IF OBJECT_ID(N'dbo.OrderFeedback', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.OrderFeedback (
        FeedbackId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_OrderFeedback_Id DEFAULT NEWSEQUENTIALID(),
        TenantId UNIQUEIDENTIFIER NOT NULL,
        DataSpace UNIQUEIDENTIFIER NOT NULL,
        OrderId UNIQUEIDENTIFIER NOT NULL,
        Rating TINYINT NOT NULL,
        Comment NVARCHAR(1000) NULL,
        CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_OrderFeedback_Created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_OrderFeedback PRIMARY KEY (FeedbackId),
        CONSTRAINT UQ_OrderFeedback_Order UNIQUE (OrderId, TenantId, DataSpace),
        CONSTRAINT FK_OrderFeedback_Order FOREIGN KEY (OrderId, TenantId, DataSpace)
            REFERENCES dbo.Orders(OrderId, TenantId, DataSpace),
        CONSTRAINT CK_OrderFeedback_Rating CHECK (Rating BETWEEN 1 AND 5)
    );
    CREATE INDEX IX_OrderFeedback_BranchCreated
        ON dbo.OrderFeedback(TenantId, DataSpace, CreatedAt DESC);
END
GO

DECLARE @currencyDefaultName sysname;
DECLARE @currencyDefaultDefinition nvarchar(max);
DECLARE @dropCurrencyDefaultSql nvarchar(max);
SELECT @currencyDefaultName = name, @currencyDefaultDefinition = definition
FROM sys.default_constraints
WHERE parent_object_id = OBJECT_ID(N'dbo.Branches')
  AND parent_column_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.Branches'), N'CurrencyCode', 'ColumnId');
IF @currencyDefaultName IS NOT NULL AND @currencyDefaultDefinition NOT LIKE N'%INR%'
BEGIN
    SET @dropCurrencyDefaultSql = N'ALTER TABLE dbo.Branches DROP CONSTRAINT ' + QUOTENAME(@currencyDefaultName);
    EXEC sys.sp_executesql @dropCurrencyDefaultSql;
    SET @currencyDefaultName = NULL;
END
IF @currencyDefaultName IS NULL
    ALTER TABLE dbo.Branches ADD CONSTRAINT DF_Branches_Currency DEFAULT 'INR' FOR CurrencyCode;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.key_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.Branches') AND name = N'UQ_Branches_DataSpace'
)
    ALTER TABLE dbo.Branches ADD CONSTRAINT UQ_Branches_DataSpace UNIQUE (DataSpace);

IF COL_LENGTH(N'dbo.Orders', N'CreatedByTenantId') IS NULL
BEGIN
    ALTER TABLE dbo.Orders ADD CreatedByTenantId UNIQUEIDENTIFIER NULL;
    ALTER TABLE dbo.Orders ADD CreatedByDataSpace UNIQUEIDENTIFIER NULL;
END
GO

IF COL_LENGTH(N'dbo.Orders', N'WaiterId') IS NULL
    ALTER TABLE dbo.Orders ADD WaiterId UNIQUEIDENTIFIER NULL;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE parent_object_id = OBJECT_ID(N'dbo.Orders') AND name = N'FK_Orders_WaiterBranch'
)
    ALTER TABLE dbo.Orders WITH CHECK ADD CONSTRAINT FK_Orders_WaiterBranch
        FOREIGN KEY (WaiterId, TenantId, DataSpace)
        REFERENCES dbo.UserBranches(UserId, TenantId, DataSpace);
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.Orders') AND name = N'IX_Orders_BranchWaiterStatus'
)
    CREATE INDEX IX_Orders_BranchWaiterStatus
        ON dbo.Orders(TenantId, DataSpace, WaiterId, Status, TableId);
GO

IF COL_LENGTH(N'dbo.RestaurantSettings', N'ThemeName') IS NULL
    ALTER TABLE dbo.RestaurantSettings ADD ThemeName NVARCHAR(20) NOT NULL
        CONSTRAINT DF_Settings_Theme DEFAULT N'Thyme' WITH VALUES;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.RestaurantSettings')
      AND name = N'CK_Settings_Theme' AND definition NOT LIKE N'%Sunrise%'
)
    ALTER TABLE dbo.RestaurantSettings DROP CONSTRAINT CK_Settings_Theme;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.RestaurantSettings') AND name = N'CK_Settings_Theme'
)
    ALTER TABLE dbo.RestaurantSettings WITH CHECK ADD CONSTRAINT CK_Settings_Theme
        CHECK (ThemeName IN (N'Thyme', N'Aurora', N'Glossy', N'Ocean', N'Sunset', N'Midnight', N'Sunrise', N'Custom'));
GO

IF COL_LENGTH(N'dbo.RestaurantSettings', N'ThemePrimary') IS NULL
    ALTER TABLE dbo.RestaurantSettings ADD ThemePrimary NVARCHAR(7) NOT NULL
        CONSTRAINT DF_Settings_ThemePrimary DEFAULT N'#244B3A' WITH VALUES;
GO

IF COL_LENGTH(N'dbo.RestaurantSettings', N'ThemeAccent') IS NULL
    ALTER TABLE dbo.RestaurantSettings ADD ThemeAccent NVARCHAR(7) NOT NULL
        CONSTRAINT DF_Settings_ThemeAccent DEFAULT N'#C99A63' WITH VALUES;
GO

IF COL_LENGTH(N'dbo.RestaurantSettings', N'ThemeBackground') IS NULL
    ALTER TABLE dbo.RestaurantSettings ADD ThemeBackground NVARCHAR(7) NOT NULL
        CONSTRAINT DF_Settings_ThemeBackground DEFAULT N'#FAFBF8' WITH VALUES;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.RestaurantSettings') AND name = N'CK_Settings_ThemeColors'
)
    ALTER TABLE dbo.RestaurantSettings WITH CHECK ADD CONSTRAINT CK_Settings_ThemeColors CHECK (
        LEN(ThemePrimary) = 7 AND ThemePrimary LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]' AND
        LEN(ThemeAccent) = 7 AND ThemeAccent LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]' AND
        LEN(ThemeBackground) = 7 AND ThemeBackground LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'
    );
GO

IF COL_LENGTH(N'dbo.MenuOffers', N'MenuItemId') IS NULL
    ALTER TABLE dbo.MenuOffers ADD MenuItemId UNIQUEIDENTIFIER NULL;

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE parent_object_id = OBJECT_ID(N'dbo.MenuOffers') AND name = N'FK_MenuOffers_MenuItem'
)
    ALTER TABLE dbo.MenuOffers WITH CHECK ADD CONSTRAINT FK_MenuOffers_MenuItem
        FOREIGN KEY (MenuItemId, TenantId, DataSpace)
        REFERENCES dbo.MenuItems(MenuItemId, TenantId, DataSpace);
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.MenuOffers') AND name = N'IX_MenuOffers_BranchItemTime'
)
    CREATE INDEX IX_MenuOffers_BranchItemTime
        ON dbo.MenuOffers(TenantId, DataSpace, MenuItemId, IsActive, StartsAt, EndsAt)
        INCLUDE (DiscountPercent);
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE parent_object_id = OBJECT_ID(N'dbo.Orders') AND name = N'FK_Orders_CreatorBranch'
)
    ALTER TABLE dbo.Orders WITH CHECK ADD CONSTRAINT FK_Orders_CreatorBranch
        FOREIGN KEY (CreatedBy, CreatedByTenantId, CreatedByDataSpace)
        REFERENCES dbo.UserBranches(UserId, TenantId, DataSpace);
GO

INSERT dbo.Roles(Name)
SELECT roleValue.Name
FROM (VALUES (N'SuperAdmin'), (N'RestaurantOwner'), (N'RestaurantAdmin'),
             (N'RestaurantManager'), (N'Waiter'), (N'Cook'), (N'KitchenStaff'), (N'Customer')) AS roleValue(Name)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Roles existing WHERE existing.Name = roleValue.Name);
IF NOT EXISTS (SELECT 1 FROM dbo.SubscriptionPlans)
    INSERT dbo.SubscriptionPlans(Name, MonthlyPrice, MaxBranches) VALUES (N'Starter', 29.00, 1), (N'Growth', 79.00, 5), (N'Enterprise', 199.00, 100);
GO

CREATE OR ALTER VIEW dbo.vw_BranchOrderTotals
AS
SELECT o.TenantId, o.DataSpace, o.OrderId, o.Status, o.CreatedAt,
       CAST(COALESCE(SUM(oi.Quantity * oi.UnitPrice), 0) AS DECIMAL(18,2)) AS Subtotal
FROM dbo.Orders o
LEFT JOIN dbo.OrderItems oi ON oi.OrderId = o.OrderId AND oi.TenantId = o.TenantId AND oi.DataSpace = o.DataSpace
GROUP BY o.TenantId, o.DataSpace, o.OrderId, o.Status, o.CreatedAt;
GO

CREATE OR ALTER PROCEDURE dbo.usp_GetBranchDashboard
    @TenantId UNIQUEIDENTIFIER,
    @DataSpace UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;
    SELECT COUNT(DISTINCT o.OrderId) AS OrdersToday,
           COALESCE(SUM(CASE WHEN o.Status <> N'Cancelled' THEN oi.Quantity * oi.UnitPrice ELSE 0 END), 0) AS SalesToday,
           COUNT(DISTINCT CASE WHEN o.Status IN (N'Pending', N'Preparing') THEN o.OrderId END) AS OpenOrders
    FROM dbo.Orders o
    LEFT JOIN dbo.OrderItems oi ON oi.OrderId = o.OrderId AND oi.TenantId = o.TenantId AND oi.DataSpace = o.DataSpace
    WHERE o.TenantId = @TenantId AND o.DataSpace = @DataSpace
      AND o.CreatedAt >= CONVERT(date, SYSUTCDATETIME());
END
GO
