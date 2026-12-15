USE [RestaurantSaaS];
GO

SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @RestaurantName NVARCHAR(160) = N'Prasanna';
DECLARE @BranchName NVARCHAR(160) = NULL; -- Set this when Prasanna has multiple active branches.

DECLARE @Menu TABLE (
    CategoryName NVARCHAR(100) NOT NULL,
    CategorySort INT NOT NULL,
    ItemName NVARCHAR(160) NOT NULL,
    Price DECIMAL(18,2) NOT NULL,
    Description NVARCHAR(500) NULL,
    PRIMARY KEY (CategoryName, ItemName)
);

INSERT @Menu (CategoryName, CategorySort, ItemName, Price, Description)
VALUES
    (N'Chai Se Pehele', 10, N'Idli Sambhar', 25.00, NULL),
    (N'Chai Se Pehele', 10, N'Wada Sambhar', 30.00, NULL),
    (N'Chai Se Pehele', 10, N'Sabudana Wada', 25.00, NULL),
    (N'Chai Se Pehele', 10, N'Sheera', 20.00, NULL),
    (N'Chai Se Pehele', 10, N'Upma', 20.00, NULL),
    (N'Chai Se Pehele', 10, N'Poha', 20.00, NULL),
    (N'Chai Se Pehele', 10, N'Poori Bhaji', 60.00, NULL),
    (N'Chai Se Pehele', 10, N'Missal Pav', 35.00, NULL),
    (N'Chai Se Pehele', 10, N'Dahi Missal Pav', 40.00, NULL),
    (N'Chai Se Pehele', 10, N'Finger Chips', 40.00, NULL),
    (N'Chai Se Pehele', 10, N'Dahi Wada', 40.00, NULL),

    (N'South Ke Khajana', 20, N'Sada Dosa', 35.00, NULL),
    (N'South Ke Khajana', 20, N'Masala Dosa', 40.00, NULL),
    (N'South Ke Khajana', 20, N'Palak Masala', 45.00, NULL),
    (N'South Ke Khajana', 20, N'Mysore Masala', 50.00, NULL),
    (N'South Ke Khajana', 20, N'Butter Masala', 45.00, NULL),
    (N'South Ke Khajana', 20, N'Cheese Masala', 60.00, NULL),
    (N'South Ke Khajana', 20, N'Sp. Masala Dosa', 60.00, NULL),
    (N'South Ke Khajana', 20, N'Rawa Masala', 50.00, NULL),
    (N'South Ke Khajana', 20, N'Rawa Sada', 45.00, NULL),
    (N'South Ke Khajana', 20, N'Sp. Rawa Masala', 65.00, NULL),
    (N'South Ke Khajana', 20, N'Onion Rawa Masala', 55.00, NULL),
    (N'South Ke Khajana', 20, N'Plain Uttappa', 35.00, NULL),
    (N'South Ke Khajana', 20, N'Onion Uttappa', 40.00, NULL),
    (N'South Ke Khajana', 20, N'Tomato Onion Uttappa', 45.00, NULL),
    (N'South Ke Khajana', 20, N'Sp. Uttappa', 60.00, NULL),
    (N'South Ke Khajana', 20, N'Masala Uttappa', 50.00, NULL),
    (N'South Ke Khajana', 20, N'Cheese Uttappa', 60.00, NULL),
    (N'South Ke Khajana', 20, N'Tomato Omelet', 60.00, NULL),
    (N'South Ke Khajana', 20, N'Sp. Tomato Omelet', 60.00, NULL),
    (N'South Ke Khajana', 20, N'Cheese Tomato Omelet', 60.00, NULL),
    (N'South Ke Khajana', 20, N'Cut Masala', 50.00, NULL),
    (N'South Ke Khajana', 20, N'Cheese Cut Masala', 60.00, NULL),

    (N'Bread Ke Kamal', 30, N'Bread Butter', 20.00, NULL),
    (N'Bread Ke Kamal', 30, N'Toast Butter', 25.00, NULL),
    (N'Bread Ke Kamal', 30, N'Veg Sandwich', 30.00, NULL),
    (N'Bread Ke Kamal', 30, N'Veg T Sandwich', 35.00, NULL),
    (N'Bread Ke Kamal', 30, N'Cheese Sandwich', 35.00, NULL),
    (N'Bread Ke Kamal', 30, N'Cheese T Sandwich', 40.00, NULL),
    (N'Bread Ke Kamal', 30, N'Jam Sandwich', 30.00, NULL),
    (N'Bread Ke Kamal', 30, N'Jam T Sandwich', 40.00, NULL),
    (N'Bread Ke Kamal', 30, N'Chatni Sandwich', 20.00, NULL),
    (N'Bread Ke Kamal', 30, N'Jam Cheese T. Sandwich', 40.00, NULL),
    (N'Bread Ke Kamal', 30, N'Veg. Cheese Sandwich', 45.00, NULL),
    (N'Bread Ke Kamal', 30, N'Omelet Sandwich', 50.00, NULL),
    (N'Bread Ke Kamal', 30, N'Omelet Cheese Sandwich', 60.00, NULL),

    (N'Thanda Thanda Cool Cool', 40, N'Soft Drinks', 16.00, NULL),
    (N'Thanda Thanda Cool Cool', 40, N'Fresh Lime Water', 10.00, NULL),
    (N'Thanda Thanda Cool Cool', 40, N'Fresh Lime Soda', 20.00, NULL),
    (N'Thanda Thanda Cool Cool', 40, N'Butter Milk', 15.00, NULL),
    (N'Thanda Thanda Cool Cool', 40, N'Lassi', 25.00, NULL),
    (N'Thanda Thanda Cool Cool', 40, N'Mango Lassi', 50.00, NULL),
    (N'Thanda Thanda Cool Cool', 40, N'Mineral Water', 20.00, NULL),

    (N'Raswale', 50, N'Mosambi Juice', 40.00, NULL),
    (N'Raswale', 50, N'Orange Juice', 50.00, NULL),
    (N'Raswale', 50, N'Ganga Jamuna', 50.00, NULL),
    (N'Raswale', 50, N'Tomato Juice', 40.00, NULL),
    (N'Raswale', 50, N'Pineapple Juice', 40.00, NULL),
    (N'Raswale', 50, N'Mango Juice', 50.00, NULL),

    (N'Doodh Aur Woh', 60, N'Banana Milk Shake', 40.00, N'Ice cream add-on is Rs. 10 extra.'),
    (N'Doodh Aur Woh', 60, N'Vanilla Milk Shake', 40.00, N'Ice cream add-on is Rs. 10 extra.'),
    (N'Doodh Aur Woh', 60, N'Chocolate Milk Shake', 40.00, N'Ice cream add-on is Rs. 10 extra.'),
    (N'Doodh Aur Woh', 60, N'Chikku Milk Shake', 50.00, N'Ice cream add-on is Rs. 10 extra.'),
    (N'Doodh Aur Woh', 60, N'Mango Milk Shake', 50.00, N'Ice cream add-on is Rs. 10 extra.'),
    (N'Doodh Aur Woh', 60, N'Rose Milk Shake', 40.00, N'Ice cream add-on is Rs. 10 extra.'),
    (N'Doodh Aur Woh', 60, N'Strawberry Milk Shake', 40.00, N'Ice cream add-on is Rs. 10 extra.'),
    (N'Doodh Aur Woh', 60, N'Cold Coffee', 40.00, NULL),
    (N'Doodh Aur Woh', 60, N'Milk Shake Ice Cream Add-on', 10.00, N'Add to any milk shake.'),

    (N'Sukka Sukka', 70, N'Vanilla (Small)', 10.00, NULL),
    (N'Sukka Sukka', 70, N'Alu Gobi', 75.00, NULL),
    (N'Sukka Sukka', 70, N'Alu Methi', 75.00, NULL),
    (N'Sukka Sukka', 70, N'Alu Jeera', 80.00, NULL),
    (N'Sukka Sukka', 70, N'Alu Mutter', 70.00, NULL),
    (N'Sukka Sukka', 70, N'Alu Capsicum', 80.00, NULL),
    (N'Sukka Sukka', 70, N'Bhendi Fry', 80.00, NULL),
    (N'Sukka Sukka', 70, N'Mushroom Fry', 90.00, NULL),
    (N'Sukka Sukka', 70, N'Alu Mushroom Fry', 90.00, NULL),
    (N'Sukka Sukka', 70, N'Mushroom Paneer Fry', 90.00, NULL),
    (N'Sukka Sukka', 70, N'Mushroom Mutter Fry', 90.00, NULL),
    (N'Sukka Sukka', 70, N'Paneer Bhurji', 100.00, NULL),
    (N'Sukka Sukka', 70, N'Paneer G.P. Bhurji', 100.00, NULL),
    (N'Sukka Sukka', 70, N'Chana Dry', 75.00, NULL),
    (N'Sukka Sukka', 70, N'Green Peas Dry', 75.00, NULL),

    (N'Khane Se Pehele', 80, N'Tomato Soup', 40.00, NULL),
    (N'Khane Se Pehele', 80, N'Veg. Soup', 40.00, NULL),
    (N'Khane Se Pehele', 80, N'SC Veg Soup', 40.00, NULL),
    (N'Khane Se Pehele', 80, N'Hot & Sour Soup', 40.00, NULL),
    (N'Khane Se Pehele', 80, N'Manchow Soup', 40.00, NULL),
    (N'Khane Se Pehele', 80, N'Palak Soup', 40.00, NULL),

    (N'Panjabi Dishes', 90, N'Plain Dal', 50.00, NULL),
    (N'Panjabi Dishes', 90, N'Dal Fry', 50.00, NULL),
    (N'Panjabi Dishes', 90, N'Butter Dal Fry', 60.00, NULL),
    (N'Panjabi Dishes', 90, N'Sp. Dal Fry', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Dal Palak', 50.00, NULL),
    (N'Panjabi Dishes', 90, N'Dal Tadka', 60.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Mutter', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Gobi', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Palak', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Methi', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Capsicum', 75.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Tomato', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Baingan', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Masala', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Paneer', 90.00, NULL),
    (N'Panjabi Dishes', 90, N'Alu Mushroom', 90.00, NULL),
    (N'Panjabi Dishes', 90, N'Chana Masala', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Green Peas Masala', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Green Peas Palak', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Gobi Masala', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Gobi Green Peas Masala', 75.00, NULL),
    (N'Panjabi Dishes', 90, N'Gobi Palak', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Bhendi Masala', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Bhendi Dopyaza', 80.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Masala', 90.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Paneer', 90.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Palak', 90.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Green Peas', 90.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Kadai', 100.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Hyderabadi', 100.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Adraki', 100.00, NULL),
    (N'Panjabi Dishes', 90, N'Baingan Masala', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Baingan Bhartha', 80.00, NULL),
    (N'Panjabi Dishes', 90, N'Tomato Fry', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Tomato Bhartha', 80.00, NULL),
    (N'Panjabi Dishes', 90, N'Stuff Tomato', 90.00, NULL),
    (N'Panjabi Dishes', 90, N'Plain Palak', 70.00, NULL),
    (N'Panjabi Dishes', 90, N'Palak Paneer', 80.00, NULL),
    (N'Panjabi Dishes', 90, N'Capsicum Masala', 80.00, NULL),
    (N'Panjabi Dishes', 90, N'Gobi Adraki', 80.00, NULL),
    (N'Panjabi Dishes', 90, N'Veg Maratha', 100.00, NULL),
    (N'Panjabi Dishes', 90, N'Veg Thawa', 100.00, NULL),
    (N'Panjabi Dishes', 90, N'Paneer Thawa', 110.00, NULL),
    (N'Panjabi Dishes', 90, N'Mushroom Thawa', 110.00, NULL),

    (N'Sabji Mandai', 100, N'Mix Vegetable', 70.00, NULL),
    (N'Sabji Mandai', 100, N'Green Vegetable', 70.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Kolhapuri', 80.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Adraki', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Boona', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Kofta', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Jaipuri', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Hyderabadi', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Kadai', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Handi', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Makhanwala', 90.00, NULL),
    (N'Sabji Mandai', 100, N'Veg. Kurma', 90.00, NULL);

DECLARE @TenantId UNIQUEIDENTIFIER;
DECLARE @DataSpace UNIQUEIDENTIFIER;
DECLARE @TenantCount INT;
DECLARE @BranchCount INT;

BEGIN TRY
    BEGIN TRANSACTION;

    SELECT @TenantCount = COUNT(*)
    FROM dbo.Tenants
    WHERE BusinessName = @RestaurantName AND Status = N'Active';

    IF @TenantCount <> 1
        THROW 50001, N'Expected exactly one active tenant named Prasanna. Check @RestaurantName.', 1;

    SELECT @TenantId = TenantId
    FROM dbo.Tenants
    WHERE BusinessName = @RestaurantName AND Status = N'Active';

    SELECT @BranchCount = COUNT(*)
    FROM dbo.Branches
    WHERE TenantId = @TenantId
      AND IsActive = 1
      AND (@BranchName IS NULL OR Name = @BranchName);

    IF @BranchCount <> 1
        THROW 50002, N'Expected exactly one active branch. Set @BranchName to the intended Prasanna workspace.', 1;

    SELECT @DataSpace = DataSpace
    FROM dbo.Branches
    WHERE TenantId = @TenantId
      AND IsActive = 1
      AND (@BranchName IS NULL OR Name = @BranchName);

    ;WITH CategorySource AS (
        SELECT CategoryName, MIN(CategorySort) AS CategorySort
        FROM @Menu
        GROUP BY CategoryName
    )
    INSERT dbo.MenuCategories(TenantId, DataSpace, Name, SortOrder)
    SELECT @TenantId, @DataSpace, source.CategoryName, source.CategorySort
    FROM CategorySource source
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.MenuCategories existing
        WHERE existing.TenantId = @TenantId
          AND existing.DataSpace = @DataSpace
          AND existing.Name = source.CategoryName
    );

    ;WITH CategorySource AS (
        SELECT CategoryName, MIN(CategorySort) AS CategorySort
        FROM @Menu
        GROUP BY CategoryName
    )
    UPDATE category
    SET SortOrder = source.CategorySort
    FROM dbo.MenuCategories category
    INNER JOIN CategorySource source ON source.CategoryName = category.Name
    WHERE category.TenantId = @TenantId AND category.DataSpace = @DataSpace;

    UPDATE item
    SET Price = source.Price,
        Description = source.Description,
        IsAvailable = 1
    FROM dbo.MenuItems item
    INNER JOIN dbo.MenuCategories category
        ON category.CategoryId = item.CategoryId
       AND category.TenantId = item.TenantId
       AND category.DataSpace = item.DataSpace
    INNER JOIN @Menu source
        ON source.CategoryName = category.Name
       AND source.ItemName = item.Name
    WHERE item.TenantId = @TenantId AND item.DataSpace = @DataSpace;

    INSERT dbo.MenuItems(TenantId, DataSpace, CategoryId, Name, Description, Price)
    SELECT @TenantId, @DataSpace, category.CategoryId, source.ItemName, source.Description, source.Price
    FROM @Menu source
    INNER JOIN dbo.MenuCategories category
        ON category.TenantId = @TenantId
       AND category.DataSpace = @DataSpace
       AND category.Name = source.CategoryName
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.MenuItems existing
        WHERE existing.TenantId = @TenantId
          AND existing.DataSpace = @DataSpace
          AND existing.CategoryId = category.CategoryId
          AND existing.Name = source.ItemName
    );

    COMMIT TRANSACTION;

    SELECT category.Name AS Category, item.Name AS MenuItem, item.Price
    FROM dbo.MenuCategories category
    INNER JOIN dbo.MenuItems item
        ON item.CategoryId = category.CategoryId
       AND item.TenantId = category.TenantId
       AND item.DataSpace = category.DataSpace
    INNER JOIN @Menu source
        ON source.CategoryName = category.Name
       AND source.ItemName = item.Name
    WHERE category.TenantId = @TenantId AND category.DataSpace = @DataSpace
    ORDER BY category.SortOrder, item.Name;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
