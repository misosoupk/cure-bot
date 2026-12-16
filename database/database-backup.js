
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
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
`);

// SAFE DATABASE MIGRATIONS
function ensureColumn(table, column, definition) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();

    if (!columns.some(item => item.name === column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

ensureColumn('sales', 'ticket_channel_id', 'TEXT');
ensureColumn('sales', 'recorded_by_id', 'TEXT');
ensureColumn('sales', 'recorded_by_tag', 'TEXT');

db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS unique_completed_ticket_sale
    ON sales(ticket_channel_id)
    WHERE ticket_channel_id IS NOT NULL AND status = 'completed';
`);

// STAFF ACTIVITY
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

// RECORD COMPLETED SALE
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
            saleId: Number(result.lastInsertRowid)
        };
    });

    return record();
}

// SELLER STATISTICS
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

// SELLER HISTORY
function getSellerSales(sellerId) {
    return db.prepare(`
        SELECT *
        FROM sales
        WHERE seller_id = ?
        ORDER BY id DESC
    `).all(sellerId);
}

// SALES LEADERBOARD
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

// CREATE LISTING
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

    const result = db.prepare(`
        INSERT INTO products (
            guild_id, seller_id, seller_tag,
            name, description, price_cents,
            availability, media_json
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        data.guildId,
        data.sellerId,
        data.sellerTag,
        data.name.trim(),
        data.description || '',
        data.priceCents,
        data.availability || 'available',
        JSON.stringify(data.media || [])
    );

    return Number(result.lastInsertRowid);
}

// GET ONE LISTING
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

// GET SELLER LISTINGS
function getSellerListings(sellerId) {
    return db.prepare(`
        SELECT * FROM products
        WHERE seller_id = ?
        ORDER BY id DESC
    `).all(sellerId).map(product => ({
        ...product,
        media: JSON.parse(product.media_json || '[]')
    }));
}

// GET ALL LISTINGS
function getAllListings(guildId) {
    return db.prepare(`
        SELECT * FROM products
        WHERE guild_id = ?
        ORDER BY id DESC
    `).all(guildId).map(product => ({
        ...product,
        media: JSON.parse(product.media_json || '[]')
    }));
}

// UPDATE LISTING
function updateListing(data) {
    const allowedFields = {
        name: 'name',
        description: 'description',
        priceCents: 'price_cents',
        availability: 'availability',
        media: 'media_json',
        storeChannelId: 'store_channel_id',
        storeMessageId: 'store_message_id'
    };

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

// REMOVE LISTING
function deleteListing(productId, sellerId) {
    const result = db.prepare(`
        DELETE FROM products
        WHERE id = ? AND seller_id = ?
    `).run(productId, sellerId);

    return result.changes > 0;
}

// SAVE DISCORD STORE MESSAGE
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
    saveListingMessage
};
