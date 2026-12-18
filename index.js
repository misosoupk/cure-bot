
require('dotenv').config();

const {
    Client,
    GatewayIntentBits,
    Partials,
    Events,
    EmbedBuilder,
    SlashCommandBuilder,
    MessageFlags
} = require('discord.js');

const welcomeEvent = require('./events/guildMemberAdd');
const config = require('./config.json');
const ticketSystem = require('./utils/tickets');
const storefront = require('./utils/storefront');
const vip = require('./utils/vip');
const reviews = require('./utils/reviews');
const payments = require('./utils/payments');
const database = require('./database/database');
const ai = require('./utils/ai');
const sellerResponse = require('./utils/seller-response');
const activity = require('./utils/activity');

const fs = require('fs');
const path = require('path');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ],
    partials: [
        Partials.Message,
        Partials.Channel,
        Partials.Reaction
    ]
});

const messageFile = path.join(__dirname, 'reaction-role-message.json');
const rulesMessageFile = path.join(__dirname, 'rules-message.json');

// STAFF COMMAND PERMISSIONS
const managementRoles = [
    '1582594473802596423',
    '1582594515074813952',
    '1582606133334515712'
];

// STAFF AND SELLER SLASH COMMANDS
const staffCommands = [
    new SlashCommandBuilder()
        .setName('staffstats')
        .setDescription('View staff activity statistics.')
        .addUserOption(option =>
            option
                .setName('member')
                .setDescription('Staff member to check.')
                .setRequired(false)
        ),

    new SlashCommandBuilder()
        .setName('staffhistory')
        .setDescription('View a staff member s activity history.')
        .addUserOption(option =>
            option
                .setName('member')
                .setDescription('Staff member to check.')
                .setRequired(false)
        ),

    new SlashCommandBuilder()
        .setName('staffleaderboard')
        .setDescription('View the staff activity leaderboard.'),

    new SlashCommandBuilder()
        .setName('sellerstats')
        .setDescription('View your personal sales statistics.')
];

// CHECK MANAGEMENT ACCESS
function hasManagementAccess(interaction) {
    return managementRoles.some(roleId =>
        interaction.member.roles.cache.has(roleId)
    );
}

// REGISTER ALL COMMANDS TOGETHER
async function registerCommands(guild) {
    const allCommands = [
        ...staffCommands.map(command => command.toJSON()),
        ...storefront.storefrontCommands,
        ...vip.vipCommands,
        ...payments.paymentCommands.map(command => command.toJSON())
    ];

    await guild.commands.set(allCommands);

    console.log('Staff, seller, storefront, VIP, and payment slash commands registered!');
}

// STAFF AND SELLER COMMAND HANDLER
async function handleStaffCommand(interaction) {
    if (!interaction.isChatInputCommand()) return;

    const command = interaction.commandName;

    if (![
        'staffstats',
        'staffhistory',
        'staffleaderboard',
        'sellerstats'
    ].includes(command)) return;

    // SELLER STATS
    if (command === 'sellerstats') {
        const stats = database.getSellerStats(interaction.user.id);

        const totalSales = stats.total_sales || 0;
        const grossSales = (stats.gross_sales_cents || 0) / 100;
        const commission = (stats.commission_cents || 0) / 100;
        const earnings = (stats.seller_earnings_cents || 0) / 100;

        const money = amount =>
            `$${amount.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            })}`;

        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setTitle('? CURE LEAKS | SELLER STATISTICS')
            .setDescription(
                `Personal sales report for **${interaction.user.tag}**`
            )
            .addFields(
                {
                    name: 'Completed Sales',
                    value: String(totalSales),
                    inline: true
                },
                {
                    name: 'Total Revenue',
                    value: money(grossSales),
                    inline: true
                },
                {
                    name: 'Your Earnings',
                    value: money(earnings),
                    inline: true
                },
                {
                    name: 'Commission',
                    value: money(commission),
                    inline: true
                },
                {
                    name: 'Earnings Rate',
                    value: '100%',
                    inline: true
                }
            )
            .setThumbnail(interaction.user.displayAvatarURL())
            .setFooter({ text: 'CURE LEAKS ?' })
            .setTimestamp();

        return interaction.reply({
            embeds: [embed],
            flags: MessageFlags.Ephemeral
        });
    }

    // MANAGEMENT COMMANDS
    if (!hasManagementAccess(interaction)) {
        return interaction.reply({
            content: 'You do not have permission to use this command.',
            flags: MessageFlags.Ephemeral
        });
    }

    const selectedUser =
        interaction.options.getUser('member') || interaction.user;

    // STAFF STATISTICS
    if (command === 'staffstats') {
        const stats = database.getStaffStats(selectedUser.id);

        const claimed = stats.find(
            item => item.action === 'ticket_claimed'
        )?.total || 0;

        const closed = stats.find(
            item => item.action === 'ticket_closed'
        )?.total || 0;

        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setTitle('? CURE LEAKS | STAFF STATISTICS')
            .setDescription(`Activity report for **${selectedUser.tag}**`)
            .addFields(
                {
                    name: 'Tickets Claimed',
                    value: String(claimed),
                    inline: true
                },
                {
                    name: 'Tickets Closed',
                    value: String(closed),
                    inline: true
                },
                {
                    name: 'Total Actions',
                    value: String(claimed + closed),
                    inline: true
                }
            )
            .setThumbnail(selectedUser.displayAvatarURL())
            .setFooter({ text: 'CURE LEAKS ?' })
            .setTimestamp();

        return interaction.reply({
            embeds: [embed],
            flags: MessageFlags.Ephemeral
        });
    }

    // STAFF HISTORY
    if (command === 'staffhistory') {
        const history = database.getStaffHistory(selectedUser.id);

        if (!history.length) {
            return interaction.reply({
                content: `No recorded staff activity found for ${selectedUser.tag}.`,
                flags: MessageFlags.Ephemeral
            });
        }

        const entries = history.slice(0, 15).map(item => {
            const action =
                item.action === 'ticket_claimed'
                    ? '?? Claimed'
                    : item.action === 'ticket_closed'
                        ? '?? Closed'
                        : item.action === 'sale_recorded'
                            ? '?? Sale Recorded'
                            : item.action;

            return `**${action}**   \`${item.ticket_name || 'Unknown ticket'}\`\n` +
                `<t:${Math.floor(new Date(item.created_at + ' UTC').getTime() / 1000)}:f>`;
        });

        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setTitle('? CURE LEAKS | STAFF HISTORY')
            .setDescription(
                `Activity history for **${selectedUser.tag}**\n\n` +
                entries.join('\n\n')
            )
            .setFooter({
                text: 'Showing up to 15 recent actions   CURE LEAKS ?'
            })
            .setTimestamp();

        return interaction.reply({
            embeds: [embed],
            flags: MessageFlags.Ephemeral
        });
    }

    // STAFF LEADERBOARD
    if (command === 'staffleaderboard') {
        const results = database.db.prepare(`
            SELECT
                staff_id,
                staff_tag,
                COUNT(*) AS total_actions
            FROM staff_actions
            GROUP BY staff_id, staff_tag
            ORDER BY total_actions DESC
            LIMIT 10
        `).all();

        if (!results.length) {
            return interaction.reply({
                content: 'No staff activity has been recorded yet.',
                flags: MessageFlags.Ephemeral
            });
        }

        const leaderboard = results.map((staff, index) => {
            return `**${index + 1}.** ${staff.staff_tag}   **${staff.total_actions} actions**`;
        });

        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setTitle('? CURE LEAKS | STAFF LEADERBOARD')
            .setDescription(leaderboard.join('\n\n'))
            .setFooter({ text: 'CURE LEAKS ?' })
            .setTimestamp();

        return interaction.reply({
            embeds: [embed],
            flags: MessageFlags.Ephemeral
        });
    }
}

// BOT STARTUP
client.once(Events.ClientReady, async (readyClient) => {
    console.log(`Cure Leaks is online as ${readyClient.user.tag}!`);

    try {
        const guild = await client.guilds.fetch(config.guildId);

        await registerCommands(guild);

        // DOLLZ REACTION ROLE PANEL
        const rolesChannel = await guild.channels.fetch(config.channels.roles);

        if (!rolesChannel || !rolesChannel.isTextBased()) {
            console.error('Roles channel not found!');
        } else {
            let panelMessage;

            if (fs.existsSync(messageFile)) {
                try {
                    const saved = JSON.parse(
                        fs.readFileSync(messageFile, 'utf8')
                    );

                    panelMessage = await rolesChannel.messages.fetch(
                        saved.messageId
                    );
                } catch {
                    panelMessage = null;
                }
            }

            if (!panelMessage) {
                panelMessage = await rolesChannel.send({
                    embeds: [{
                        color: 0xFF1493,
                        title: '? CURE LEAKS | GET YOUR ROLE',
                        description:
                            'React below with ?? to receive the **Dollz** role!\n\n' +
                            'Remove your reaction to remove the role.'
                    }]
                });

                fs.writeFileSync(
                    messageFile,
                    JSON.stringify({ messageId: panelMessage.id }, null, 2)
                );

                await panelMessage.react('??');
                console.log('Dollz reaction-role panel created!');
            } else {
                console.log('Existing Dollz reaction-role panel found!');
            }
        }

        // SERVER RULES EMBED
        if (!config.channels.rules) {
            console.error('Rules channel ID is missing from config.json!');
        } else {
            const rulesChannel = await guild.channels.fetch(
                config.channels.rules
            );

            if (!rulesChannel || !rulesChannel.isTextBased()) {
                console.error('Rules channel not found!');
            } else {
                let rulesMessage;

                if (fs.existsSync(rulesMessageFile)) {
                    try {
                        const saved = JSON.parse(
                            fs.readFileSync(rulesMessageFile, 'utf8')
                        );

                        rulesMessage = await rulesChannel.messages.fetch(
                            saved.messageId
                        );
                    } catch {
                        rulesMessage = null;
                    }
                }

                if (!rulesMessage) {
                    const rulesEmbed = new EmbedBuilder()
                        .setColor('#FF1493')
                        .setTitle('? CURE LEAKS | SERVER RULES')
                        .setDescription(
                            '**1. RESPECT EVERYONE**\n' +
                            'Treat everyone respectfully. Harassment, bullying, discrimination, threats, and unnecessary drama are not allowed.\n\n' +

                            '**2. NO SPAM OR ADVERTISING**\n' +
                            'Do not flood chats, send unsolicited promotions, or advertise without permission.\n\n' +

                            '**3. USE THE CORRECT CHANNELS**\n' +
                            'Keep conversations and posts in their appropriate channels.\n\n' +

                            '**4. NO SCAMMING**\n' +
                            'Fake payments, misleading listings, impersonation, and fraudulent activity are strictly prohibited.\n\n' +

                            '**5. STORE PURCHASES**\n' +
                            '  Review the listing and description before purchasing.\n' +
                            '  Confirm product details with the seller before sending payment.\n' +
                            '  Only purchase through authorized Cure Leaks sellers.\n' +
                            '  Follow the seller s provided payment instructions.\n\n' +

                            '**6. NO REFUNDS**\n' +
                            '**ALL SALES ARE FINAL. NO REFUNDS OR REFUND REQUESTS.**\n' +
                            'Make sure you understand what you are purchasing before paying. Ask the seller any questions beforehand.\n\n' +

                            '**7. SELLER RESPONSIBILITY**\n' +
                            'Sellers must provide accurate listings, honor advertised products, and communicate professionally.\n\n' +

                            '**8. VIP & BOOSTER ACCESS**\n' +
                            'VIP access is subscription-based. Booster access is reserved for members actively boosting the server.\n\n' +

                            '**9. STAFF AUTHORITY**\n' +
                            'Follow staff instructions. If you need help or wish to dispute an issue, open a ticket.\n\n' +

                            '**10. PRIVACY & CONTENT**\n' +
                            'Do not expose personal information or redistribute private content without authorization.'
                        )
                        .setFooter({ text: 'CURE LEAKS ?' })
                        .setTimestamp();

                    rulesMessage = await rulesChannel.send({
                        embeds: [rulesEmbed]
                    });

                    fs.writeFileSync(
                        rulesMessageFile,
                        JSON.stringify(
                            { messageId: rulesMessage.id },
                            null,
                            2
                        )
                    );

                    console.log('Cure Leaks rules embed posted!');
                } else {
                    console.log('Existing rules embed found!');
                }
            }
        }

        // AUTOMATIC TICKET SETUP
        await ticketSystem.setupTickets(client);

        // LIVE DISCORD ACTIVITY
        activity.startActivity(client, ai, sellerResponse);

        // VIP SUBSCRIPTION PANEL
        await vip.publishVipPanel(client);
        console.log('VIP subscription panel is ready!');

        // CHECK FOR EXPIRED VIP SUBSCRIPTIONS ON STARTUP
        await vip.checkVipExpirations(client);

        // CHECK VIP EXPIRATIONS EVERY MINUTE
        setInterval(() => {
            vip.checkVipExpirations(client).catch(error => {
                console.error('VIP expiration check error:', error);
            });
        }, 60 * 1000);

        console.log('VIP expiration monitoring started!');

    } catch (error) {
        console.error('Startup setup error:', error);
    }
});

// REGISTER TICKET INTERACTIONS
ticketSystem.registerTicketInteractions(client);

// REGISTER REVIEW / VOUCH INTERACTIONS
reviews.registerReviewInteractions(client);

// AI AND SELLER RESPONSE MESSAGE LISTENER
client.on(Events.MessageCreate, message => {
    sellerResponse.handleMessage(message).catch(error => {
        console.error('Seller response handler error:', error);
    });

    ai.handleMessage(message).catch(error => {
        console.error('AI message handler error:', error);
    });
});

// ALL INTERACTIONS
client.on(Events.InteractionCreate, async interaction => {
    try {
        if (interaction.isButton()) {
            const handled = await vip.handleVipButton(interaction);

            if (handled) return;
        }

        if (interaction.isChatInputCommand()) {
            await handleStaffCommand(interaction);

            if (interaction.replied || interaction.deferred) return;

            const vipHandled = await vip.handleVipCommand(interaction);

            if (vipHandled) return;

            const paymentHandled = await payments.handlePaymentCommand(
                interaction,
                client
            );

            if (paymentHandled) return;

            await storefront.handleStorefrontCommand(
                interaction,
                client
            );
        }

    } catch (error) {
        console.error('Interaction error:', error);

        const reply = {
            content: 'Something went wrong while running that command. Please try again or contact staff.',
            flags: MessageFlags.Ephemeral
        };

        if (interaction.deferred || interaction.replied) {
            await interaction.followUp(reply).catch(() => {});
        } else {
            await interaction.reply(reply).catch(() => {});
        }
    }
});

// WELCOME SYSTEM
client.on(Events.GuildMemberAdd, (member) => {
    welcomeEvent.execute(member).catch(console.error);
});

// DOLLZ REACTION ROLE SYSTEM
async function handleReaction(reaction, user, addRole) {
    if (user.bot) return;

    try {
        if (reaction.partial) await reaction.fetch();

        if (reaction.message.channelId !== config.channels.roles) return;
        if (reaction.emoji.name !== '??' && reaction.emoji.name !== '?') return;

        const guild = reaction.message.guild;
        const member = await guild.members.fetch(user.id);
        const role = await guild.roles.fetch(config.roles.dollz);

        if (!role) {
            console.error('Dollz role not found!');
            return;
        }

        if (addRole) {
            await member.roles.add(role);
            console.log(`Dollz role added to ${user.tag}`);
        } else {
            await member.roles.remove(role);
            console.log(`Dollz role removed from ${user.tag}`);
        }
    } catch (error) {
        console.error('Reaction role error:', error);
    }
}

client.on(Events.MessageReactionAdd, (reaction, user) => {
    handleReaction(reaction, user, true);
});

client.on(Events.MessageReactionRemove, (reaction, user) => {
    handleReaction(reaction, user, false);
});

// LOGIN
client.login(process.env.DISCORD_TOKEN);
