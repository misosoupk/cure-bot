
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const config = require('../config.json');

const dbPath = path.join(__dirname, '..', config.database.path);

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
    CREATE TABLE IF NOT EXISTS staff_actions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        staff_id TEXT NOT NULL,
        staff_tag TEXT NOT NULL,
        action TEXT NOT NULL,
        ticket_channel_id TEXT,
        ticket_name TEXT,
        ticket_owner_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        seller_tag TEXT NOT NULL,
        buyer_id TEXT NOT NULL,
        buyer_tag TEXT NOT NULL,
        product_name TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        commission_cents INTEGER NOT NULL DEFAULT 0,
        seller_earnings_cents INTEGER NOT NULL,
        payment_method TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        verified_by_id TEXT,
        verified_by_tag TEXT,
        ticket_channel_id TEXT,
        recorded_by_id TEXT,
        recorded_by_tag TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        seller_tag TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        price_cents INTEGER NOT NULL,
        availability TEXT NOT NULL DEFAULT 'available',
        media_json TEXT NOT NULL DEFAULT '[]',
        store_channel_id TEXT,
        store_message_id TEXT,
        stock_quantity INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS vip_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_tag TEXT NOT NULL,
        started_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        approved_by_id TEXT,
        approved_by_tag TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS unique_vip_subscription
    ON vip_subscriptions(guild_id, user_id);

    CREATE TABLE IF NOT EXISTS reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        sale_id INTEGER NOT NULL UNIQUE,
        customer_id TEXT NOT NULL,
        customer_tag TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        seller_tag TEXT NOT NULL,
        rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
        review_text TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sale_id) REFERENCES sales(id)
    );

    CREATE TABLE IF NOT EXISTS seller_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        seller_tag TEXT NOT NULL,
        method TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(guild_id, seller_id, method)
    );

    CREATE TABLE IF NOT EXISTS ai_ticket_handoffs (
        channel_id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        handed_off_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
`);

// ==========================================
// SAFE DATABASE MIGRATIONS
// ==========================================

function ensureColumn(table, column, definition) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();

    if (!columns.some(item => item.name === column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

ensureColumn('sales', 'ticket_channel_id', 'TEXT');
ensureColumn('sales', 'recorded_by_id', 'TEXT');
ensureColumn('sales', 'recorded_by_tag', 'TEXT');
ensureColumn('products', 'store_channel_id', 'TEXT');
ensureColumn('products', 'store_message_id', 'TEXT');
ensureColumn('products', 'stock_quantity', 'INTEGER NOT NULL DEFAULT 0');

// ==========================================
// STAFF ACTIVITY
// ==========================================

const insertAction = db.prepare(`
    INSERT INTO staff_actions (
        guild_id, staff_id, staff_tag, action,
        ticket_channel_id, ticket_name, ticket_owner_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
`);

function logStaffAction(data) {
    insertAction.run(
        data.guildId,
        data.staffId,
        data.staffTag,
        data.action,
        data.ticketChannelId || null,
        data.ticketName || null,
        data.ticketOwnerId || null
    );
}

function getStaffStats(staffId) {
    return db.prepare(`
        SELECT action, COUNT(*) AS total
        FROM staff_actions
        WHERE staff_id = ?
        GROUP BY action
    `).all(staffId);
}

function getStaffHistory(staffId) {
    return db.prepare(`
        SELECT *
        FROM staff_actions
        WHERE staff_id = ?
        ORDER BY id DESC
    `).all(staffId);
}

// ==========================================
// RECORD COMPLETED SALE
// ==========================================

function logSale(data) {
    if (!Number.isSafeInteger(data.amountCents) || data.amountCents <= 0) {
        throw new Error('Sale amount must be a positive number of cents.');
    }

    if (!data.ticketChannelId) {
        throw new Error('Ticket channel ID is required.');
    }

    const record = db.transaction(() => {
        const existing = db.prepare(`
            SELECT id FROM sales
            WHERE ticket_channel_id = ? AND status = 'completed'
        `).get(data.ticketChannelId);

        if (existing) {
            return { alreadySold: true, saleId: existing.id };
        }

        // Only product purchases reduce listing stock.
        // The stock update and sale record share one transaction.
        if (data.productId !== undefined && data.productId !== null) {
            const stockUpdate = db.prepare(`
                UPDATE products
                SET
                    stock_quantity = stock_quantity - 1,
                    availability = CASE
                        WHEN stock_quantity - 1 <= 0 THEN 'unavailable'
                        ELSE availability
                    END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                  AND stock_quantity > 0
            `).run(data.productId);

            if (stockUpdate.changes === 0) {
                throw new Error('This product is out of stock. The sale was not recorded.');
            }
        }

        const result = db.prepare(`
            INSERT INTO sales (
                guild_id, seller_id, seller_tag,
                buyer_id, buyer_tag, product_name,
                amount_cents, commission_cents,
                seller_earnings_cents, payment_method,
                status, verified_by_id, verified_by_tag,
                ticket_channel_id, recorded_by_id, recorded_by_tag,
                completed_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'completed',
                    ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).run(
            data.guildId,
            data.sellerId,
            data.sellerTag,
            data.buyerId,
            data.buyerTag,
            data.productName,
            data.amountCents,
            data.amountCents,
            data.paymentMethod || null,
            data.recordedById,
            data.recordedByTag,
            data.ticketChannelId,
            data.recordedById,
            data.recordedByTag
        );

        logStaffAction({
            guildId: data.guildId,
            staffId: data.recordedById,
            staffTag: data.recordedByTag,
            action: 'sale_recorded',
            ticketChannelId: data.ticketChannelId,
            ticketName: data.productName,
            ticketOwnerId: data.buyerId
        });

        return {
            alreadySold: false,
            saleId: Number(result.lastInsertRowid),
            productId: data.productId ?? null
        };
    });

    return record();
}

// ==========================================
// SELLER STATISTICS
// ==========================================

function getSellerStats(sellerId) {
    return db.prepare(`
        SELECT
            COUNT(*) AS total_sales,
            COALESCE(SUM(amount_cents), 0) AS gross_sales_cents,
            COALESCE(SUM(commission_cents), 0) AS commission_cents,
            COALESCE(SUM(seller_earnings_cents), 0) AS seller_earnings_cents
        FROM sales
        WHERE seller_id = ? AND status = 'completed'
    `).get(sellerId);
}

function getSellerSales(sellerId) {
    return db.prepare(`
        SELECT *
        FROM sales
        WHERE seller_id = ?
        ORDER BY id DESC
    `).all(sellerId);
}

function getSalesLeaderboard() {
    return db.prepare(`
        SELECT
            seller_id,
            seller_tag,
            COUNT(*) AS total_sales,
            SUM(amount_cents) AS gross_sales_cents,
            SUM(seller_earnings_cents) AS earnings_cents
        FROM sales
        WHERE status = 'completed'
        GROUP BY seller_id, seller_tag
        ORDER BY gross_sales_cents DESC
    `).all();
}

// ==========================================
// PRODUCT STOREFRONT
// ==========================================

function createListing(data) {
    if (!data.guildId || !data.sellerId || !data.sellerTag) {
        throw new Error('Missing seller or server information.');
    }

    if (!data.name || !data.name.trim()) {
        throw new Error('Product name is required.');
    }

    if (!Number.isSafeInteger(data.priceCents) || data.priceCents <= 0) {
        throw new Error('Product price must be a positive amount.');
    }

    const stockQuantity = data.stockQuantity;

    if (!Number.isSafeInteger(stockQuantity) || stockQuantity < 1) {
        throw new Error('Initial stock must be a whole number of at least 1.');
    }

    const availability = stockQuantity === 0
        ? 'unavailable'
        : (data.availability || 'available');

    const result = db.prepare(`
        INSERT INTO products (
            guild_id, seller_id, seller_tag,
            name, description, price_cents,
            availability, media_json, store_channel_id,
            stock_quantity
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        data.guildId,
        data.sellerId,
        data.sellerTag,
        data.name.trim(),
        data.description || '',
        data.priceCents,
        availability,
        JSON.stringify(data.media || []),
        data.storeChannelId || config.channels.store,
        stockQuantity
    );

    return Number(result.lastInsertRowid);
}

function getListing(productId) {
    const product = db.prepare(`
        SELECT * FROM products WHERE id = ?
    `).get(productId);

    if (!product) return null;

    return {
        ...product,
        media: JSON.parse(product.media_json || '[]')
    };
}

function getSellerListings(sellerId, storeChannelId = null) {
    const query = storeChannelId
        ? db.prepare(`
            SELECT * FROM products
            WHERE seller_id = ? AND store_channel_id = ?
            ORDER BY id DESC
        `).all(sellerId, storeChannelId)
        : db.prepare(`
            SELECT * FROM products
            WHERE seller_id = ?
            ORDER BY id DESC
        `).all(sellerId);

    return query.map(product => ({
        ...product,
        media: JSON.parse(product.media_json || '[]')
    }));
}

function getAllListings(guildId, storeChannelId = null) {
    const query = storeChannelId
        ? db.prepare(`
            SELECT * FROM products
            WHERE guild_id = ? AND store_channel_id = ?
            ORDER BY id DESC
        `).all(guildId, storeChannelId)
        : db.prepare(`
            SELECT * FROM products
            WHERE guild_id = ?
            ORDER BY id DESC
        `).all(guildId);

    return query.map(product => ({
        ...product,
        media: JSON.parse(product.media_json || '[]')
    }));
}

function updateListing(data) {
    const allowedFields = {
        name: 'name',
        description: 'description',
        priceCents: 'price_cents',
        availability: 'availability',
        media: 'media_json',
        storeChannelId: 'store_channel_id',
        storeMessageId: 'store_message_id',
        stockQuantity: 'stock_quantity'
    };

    if (
        Object.prototype.hasOwnProperty.call(data, 'stockQuantity') &&
        (!Number.isSafeInteger(data.stockQuantity) || data.stockQuantity < 0)
    ) {
        throw new Error('Stock must be a whole number of zero or greater.');
    }

    const updates = [];
    const values = [];

    for (const [key, column] of Object.entries(allowedFields)) {
        if (!Object.prototype.hasOwnProperty.call(data, key)) continue;

        updates.push(`${column} = ?`);

        values.push(
            key === 'media'
                ? JSON.stringify(data.media || [])
                : data[key]
        );
    }

    // Explicitly mark a listing unavailable when stock reaches zero.
    if (
        Object.prototype.hasOwnProperty.call(data, 'stockQuantity') &&
        data.stockQuantity === 0
    ) {
        updates.push("availability = 'unavailable'");
    }

    if (!updates.length) return false;

    updates.push('updated_at = CURRENT_TIMESTAMP');

    values.push(data.productId, data.sellerId);

    const result = db.prepare(`
        UPDATE products
        SET ${updates.join(', ')}
        WHERE id = ? AND seller_id = ?
    `).run(...values);

    return result.changes > 0;
}

function deleteListing(productId, sellerId) {
    const result = db.prepare(`
        DELETE FROM products
        WHERE id = ? AND seller_id = ?
    `).run(productId, sellerId);

    return result.changes > 0;
}

function saveListingMessage(productId, sellerId, channelId, messageId) {
    const result = db.prepare(`
        UPDATE products
        SET store_channel_id = ?,
            store_message_id = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND seller_id = ?
    `).run(channelId, messageId, productId, sellerId);

    return result.changes > 0;
}

// ==========================================
// SELLER PAYMENT INFORMATION
// ==========================================

function saveSellerPayment(data) {
    if (!data.guildId || !data.sellerId || !data.method || !data.details) {
        throw new Error('Missing seller payment information.');
    }

    db.prepare(`
        INSERT INTO seller_payments (
            guild_id, seller_id, seller_tag, method, details
        )
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(guild_id, seller_id, method)
        DO UPDATE SET
            seller_tag = excluded.seller_tag,
            details = excluded.details,
            updated_at = CURRENT_TIMESTAMP
    `).run(
        data.guildId,
        data.sellerId,
        data.sellerTag,
        data.method,
        data.details.trim()
    );

    return true;
}

function getSellerPayments(guildId, sellerId) {
    return db.prepare(`
        SELECT method, details, updated_at
        FROM seller_payments
        WHERE guild_id = ? AND seller_id = ?
        ORDER BY method ASC
    `).all(guildId, sellerId);
}

function removeSellerPayment(guildId, sellerId, method) {
    const result = db.prepare(`
        DELETE FROM seller_payments
        WHERE guild_id = ? AND seller_id = ? AND method = ?
    `).run(guildId, sellerId, method);

    return result.changes > 0;
}

// ==========================================
// VIP SUBSCRIPTIONS
// ==========================================

function activateVipSubscription(data) {
    const now = new Date();

    const existing = db.prepare(`
        SELECT * FROM vip_subscriptions
        WHERE guild_id = ? AND user_id = ?
    `).get(data.guildId, data.userId);

    const oldExpiry = existing ? new Date(existing.expires_at) : now;
    const startFrom = oldExpiry > now ? oldExpiry : now;

    const startedAt = existing && oldExpiry > now
        ? existing.started_at
        : now.toISOString();

    const expiresAt = new Date(
        startFrom.getTime() + 30 * 24 * 60 * 60 * 1000
    ).toISOString();

    db.prepare(`
        INSERT INTO vip_subscriptions (
            guild_id, user_id, user_tag,
            started_at, expires_at, status,
            approved_by_id, approved_by_tag
        )
        VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
        ON CONFLICT(guild_id, user_id) DO UPDATE SET
            user_tag = excluded.user_tag,
            started_at = excluded.started_at,
            expires_at = excluded.expires_at,
            status = 'active',
            approved_by_id = excluded.approved_by_id,
            approved_by_tag = excluded.approved_by_tag
    `).run(
        data.guildId,
        data.userId,
        data.userTag,
        startedAt,
        expiresAt,
        data.approvedById || null,
        data.approvedByTag || null
    );

    return getVipSubscription(data.guildId, data.userId);
}

function getVipSubscription(guildId, userId) {
    return db.prepare(`
        SELECT * FROM vip_subscriptions
        WHERE guild_id = ? AND user_id = ?
    `).get(guildId, userId) || null;
}

function getExpiredVipSubscriptions() {
    return db.prepare(`
        SELECT * FROM vip_subscriptions
        WHERE status = 'active' AND expires_at <= ?
    `).all(new Date().toISOString());
}

function expireVipSubscription(guildId, userId) {
    return db.prepare(`
        UPDATE vip_subscriptions
        SET status = 'expired'
        WHERE guild_id = ? AND user_id = ?
    `).run(guildId, userId).changes > 0;
}

function removeVipSubscription(guildId, userId) {
    return db.prepare(`
        UPDATE vip_subscriptions
        SET status = 'removed'
        WHERE guild_id = ? AND user_id = ?
    `).run(guildId, userId).changes > 0;
}

// ==========================================
// REVIEWS AND VOUCHES
// ==========================================

function createReview(data) {
    if (!Number.isInteger(data.rating) || data.rating < 1 || data.rating > 5) {
        throw new Error('Rating must be between 1 and 5.');
    }

    if (!data.reviewText || !data.reviewText.trim()) {
        throw new Error('Review text is required.');
    }

    const sale = db.prepare(`
        SELECT * FROM sales
        WHERE id = ? AND guild_id = ? AND buyer_id = ? AND status = 'completed'
    `).get(data.saleId, data.guildId, data.customerId);

    if (!sale) {
        throw new Error('No eligible completed purchase was found.');
    }

    const result = db.prepare(`
        INSERT INTO reviews (
            guild_id, sale_id, customer_id, customer_tag,
            seller_id, seller_tag, rating, review_text
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        data.guildId,
        data.saleId,
        data.customerId,
        data.customerTag,
        sale.seller_id,
        sale.seller_tag,
        data.rating,
        data.reviewText.trim()
    );

    return Number(result.lastInsertRowid);
}

function getReviewBySale(saleId) {
    return db.prepare(`
        SELECT * FROM reviews WHERE sale_id = ?
    `).get(saleId) || null;
}

function getReviewsBySeller(sellerId) {
    return db.prepare(`
        SELECT * FROM reviews
        WHERE seller_id = ?
        ORDER BY id DESC
    `).all(sellerId);
}

function getReviewStats(sellerId) {
    return db.prepare(`
        SELECT
            COUNT(*) AS total_reviews,
            ROUND(AVG(rating), 2) AS average_rating
        FROM reviews
        WHERE seller_id = ?
    `).get(sellerId);
}

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
    db,
    logStaffAction,
    getStaffStats,
    getStaffHistory,
    logSale,
    getSellerStats,
    getSellerSales,
    getSalesLeaderboard,
    createListing,
    getListing,
    getSellerListings,
    getAllListings,
    updateListing,
    deleteListing,
    saveListingMessage,
    saveSellerPayment,
    getSellerPayments,
    removeSellerPayment,
    activateVipSubscription,
    getVipSubscription,
    getExpiredVipSubscriptions,
    expireVipSubscription,
    removeVipSubscription,
    createReview,
    getReviewBySale,
    getReviewsBySeller,
    getReviewStats
};
