
const config = require('../config.json');

const timers = new Map();

const SELLER_RESPONSE_TIME = 5 * 60 * 1000;

function clearTimer(channelId) {
    const timer = timers.get(channelId);

    if (timer) {
        clearTimeout(timer.timeout);
        timers.delete(channelId);
    }
}

function startTimer(channel, sellerId) {
    clearTimer(channel.id);

    const timer = {
        sellerId,
        stage: 0,
        timeout: null
    };

    timers.set(channel.id, timer);
    scheduleEscalation(channel, timer);
}

function scheduleEscalation(channel, timer) {
    timer.timeout = setTimeout(async () => {
        if (timers.get(channel.id) !== timer) return;

        try {
            if (timer.stage === 0) {
                timer.stage = 1;

                await channel.send({
                    content:
                        `⏰ <@&${config.roles.staff}> ` +
                        `The seller <@${timer.sellerId}> has not responded ` +
                        `within 5 minutes. Please check this purchase ticket.`,
                    allowedMentions: {
                        roles: [config.roles.staff],
                        users: [timer.sellerId]
                    }
                });
            } else if (timer.stage === 1) {
                timer.stage = 2;

                await channel.send({
                    content:
                        `⚠️ <@&${config.roles.management}> ` +
                        `This purchase ticket still needs attention. ` +
                        `Neither the seller nor Staff has responded.`,
                    allowedMentions: {
                        roles: [config.roles.management]
                    }
                });

                clearTimer(channel.id);
                return;
            }
        } catch (error) {
            console.error('Seller response escalation error:', error);
        }

        if (timers.get(channel.id) === timer) {
            scheduleEscalation(channel, timer);
        }
    }, SELLER_RESPONSE_TIME);
}

async function handleMessage(message) {
    if (!message.guild || message.author.bot) return;
    if (!timers.has(message.channel.id)) return;

    const timer = timers.get(message.channel.id);

    // Seller response always stops the timer.
    if (message.author.id === timer.sellerId) {
        clearTimer(message.channel.id);
        return;
    }

    // Staff can stop the Management escalation,
    // but cannot cancel the seller's original five-minute window.
    if (timer.stage < 1) return;

    const roles = message.member?.roles?.cache;

    if (!roles) return;

    const staffRoles = [
        config.roles.staff,
        config.roles.management,
        config.roles.owner,
        config.roles.admin
    ].filter(Boolean);

    if (staffRoles.some(roleId => roles.has(roleId))) {
        clearTimer(message.channel.id);
    }
}

// LIVE ACTIVITY: Number of sellers currently awaiting a response.
function getActiveCount() {
    return timers.size;
}

module.exports = {
    startTimer,
    handleMessage,
    clearTimer,
    getActiveCount
};
