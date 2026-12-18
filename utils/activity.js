
const {
    ActivityType,
    Events
} = require('discord.js');

const database = require('../database/database');
const config = require('../config.json');

const UPDATE_INTERVAL = 20 * 1000;

let activityInterval = null;
let currentActivityIndex = 0;

function getTicketChannels(guild) {
    return guild.channels.cache.filter(channel =>
        channel.isTextBased() &&
        channel.topic &&
        channel.topic.includes('ticket-owner:')
    );
}

function getDatabaseStats(guildId) {
    const products = database.db.prepare(`
        SELECT COUNT(*) AS total
        FROM products
        WHERE guild_id = ?
    `).get(guildId).total;

    const completedSales = database.db.prepare(`
        SELECT COUNT(*) AS total
        FROM sales
        WHERE guild_id = ? AND status = 'completed'
    `).get(guildId).total;

    const pendingOrders = database.db.prepare(`
        SELECT COUNT(*) AS total
        FROM sales
        WHERE guild_id = ? AND status = 'pending'
    `).get(guildId).total;

    const sellers = database.db.prepare(`
        SELECT COUNT(*) AS total
        FROM (
            SELECT seller_id FROM products WHERE guild_id = ?
            UNION
            SELECT seller_id FROM sales WHERE guild_id = ?
            UNION
            SELECT seller_id FROM seller_payments WHERE guild_id = ?
        )
    `).get(guildId, guildId, guildId).total;

    return {
        products,
        completedSales,
        pendingOrders,
        sellers
    };
}

function getStaffWaitingCount(ticketChannels, ai) {
    let total = 0;

    for (const channel of ticketChannels.values()) {
        const topic = channel.topic || '';
        const unclaimed = !topic.includes('claimed-by:') ||
            topic.includes('claimed-by:none');

        if (unclaimed && ai.hasHandoff(channel.id)) {
            total++;
        }
    }

    return total;
}

function buildActivities(guild, ai, sellerResponse) {
    const ticketChannels = getTicketChannels(guild);
    const openTickets = ticketChannels.size;

    const processingTickets = ai.getProcessingCount();
    const waitingSellers = sellerResponse.getActiveCount();
    const waitingStaff = getStaffWaitingCount(ticketChannels, ai);

    const stats = getDatabaseStats(guild.id);

    return [
        {
            text: `Watching ${openTickets} Open Tickets`,
            type: ActivityType.Watching
        },
        {
            text: processingTickets > 0
                ? `Helping ${processingTickets} Customers`
                : 'Helping Customers',
            type: ActivityType.Watching
        },
        {
            text: `Typing in ${processingTickets} Tickets`,
            type: ActivityType.Watching
        },
        {
            text: `Waiting on ${waitingSellers} Sellers`,
            type: ActivityType.Watching
        },
        {
            text: `Waiting for Staff in ${waitingStaff} Tickets`,
            type: ActivityType.Watching
        },
        {
            text: `Watching ${stats.sellers} Sellers`,
            type: ActivityType.Watching
        },
        {
            text: `Monitoring ${stats.products} Products`,
            type: ActivityType.Watching
        },
        {
            text: `Processing ${stats.pendingOrders} Orders`,
            type: ActivityType.Watching
        },
        {
            text: `Tracking ${stats.completedSales} Completed Sales`,
            type: ActivityType.Watching
        }
    ];
}

function updateActivity(client, ai, sellerResponse) {
    const guild = client.guilds.cache.get(config.guildId);

    if (!guild || !client.user) return;

    try {
        const activities = buildActivities(guild, ai, sellerResponse);

        if (!activities.length) {
            client.user.setActivity('Over Cure Leaks', {
                type: ActivityType.Watching
            });
            return;
        }

        currentActivityIndex %= activities.length;

        const activity = activities[currentActivityIndex];

        client.user.setActivity(activity.text, {
            type: activity.type
        });

        currentActivityIndex++;
    } catch (error) {
        console.error('Cure Leaks activity update error:', error);
    }
}

function startActivity(client, ai, sellerResponse) {
    if (activityInterval) {
        clearInterval(activityInterval);
    }

    updateActivity(client, ai, sellerResponse);

    activityInterval = setInterval(() => {
        updateActivity(client, ai, sellerResponse);
    }, UPDATE_INTERVAL);

    console.log('Cure Leaks live activity rotation started!');
}

function stopActivity() {
    if (activityInterval) {
        clearInterval(activityInterval);
        activityInterval = null;
    }
}

module.exports = {
    startActivity,
    stopActivity,
    updateActivity
};
