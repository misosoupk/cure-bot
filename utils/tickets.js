
const {
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    PermissionFlagsBits,
    AttachmentBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    MessageFlags
} = require('discord.js');

const fs = require('fs');
const path = require('path');
const config = require('../config.json');
const database = require('../database/database');
const reviews = require('./reviews');
const ai = require('./ai');
const sellerResponse = require('./seller-response');
const storefront = require('./storefront');

const panelFile = path.join(__dirname, '..', 'ticket-panel-message.json');
const ticketTypes = config.tickets.types;

const MANAGEMENT_ROLES = [
    '1582594473802596423',
    '1582594515074813952',
    '1582606133334515712'
];

const TICKET_CATEGORY_IDS = {
    purchase: '1582728775940964442',
    vip: '1582728779061788752',
    general: '1582728780193996873',
    sellerApplication: '1582728782563778560',
    report: '1582728783738445965'
};

function getAccessRoleIds(type) {
    return (type?.access || [])
        .map(key => config.roles[key])
        .filter(Boolean);
}

function hasRole(member, roleId) {
    return Boolean(roleId && member?.roles?.cache?.has(roleId));
}

function hasManagementAccess(member) {
    return MANAGEMENT_ROLES.some(roleId => hasRole(member, roleId));
}

function getTicketDetails(channel) {
    const ownerId = channel.topic?.match(/ticket-owner:(\d+)/)?.[1];
    const key = channel.topic?.match(/ticket-type:([^;]+)/)?.[1];
    const claimedBy = channel.topic?.match(/claimed-by:([^;]+)/)?.[1];
    const productId = channel.topic?.match(/product-id:(\d+)/)?.[1];
    const productSeller = channel.topic?.match(/product-seller:(\d+)/)?.[1];

    return {
        ownerId,
        key,
        claimedBy,
        productId,
        productSeller
    };
}

function getCategoryId(key) {
    return TICKET_CATEGORY_IDS[key];
}

function cleanUsername(username) {
    return username
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .slice(0, 20) || 'member';
}

function getStock(product) {
    return Number(product.stock_quantity ?? 0);
}


// SET UP TICKET CATEGORIES AND PANEL
async function setupTickets(client) {
    const guild = await client.guilds.fetch(config.guildId);

    for (const [key, type] of Object.entries(ticketTypes)) {
        const categoryId = getCategoryId(key);

        if (!categoryId) {
            console.error(`No category ID configured for ticket type: ${key}`);
            continue;
        }

        const category = await guild.channels.fetch(categoryId).catch(() => null);

        if (!category || category.type !== ChannelType.GuildCategory) {
            console.error(
                `Ticket category missing or invalid: ${key} | ID: ${categoryId}`
            );
        } else {
            console.log(
                `Ticket category verified: ${type.label} | ${category.id}`
            );
        }
    }

    const panelChannel = await guild.channels.fetch(
        config.channels.ticketPanel
    );

    if (!panelChannel || !panelChannel.isTextBased()) {
        console.error('Ticket panel channel not found!');
        return;
    }

    let panelMessage;

    if (fs.existsSync(panelFile)) {
        try {
            const saved = JSON.parse(
                fs.readFileSync(panelFile, 'utf8')
            );

            panelMessage = await panelChannel.messages.fetch(
                saved.messageId
            );
        } catch {
            panelMessage = null;
        }
    }

    if (!panelMessage) {
        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setTitle('⚡ CURE LEAKS | SUPPORT CENTER')
            .setDescription(
                'Need help? Select the type of ticket you want to open below.\n\n' +
                '**Available Tickets**\n' +
                '🛒 Purchase Support\n' +
                '💎 VIP Management\n' +
                '❓ General Questions\n' +
                '📋 Seller Applications\n' +
                '⚠️ Report a Problem\n\n' +
                'Please provide the details of your request once your private ticket is created.'
            )
            .setFooter({ text: 'CURE LEAKS ⚡' });

        const menu = new StringSelectMenuBuilder()
            .setCustomId('cure_ticket_create')
            .setPlaceholder('Select a ticket type...')
            .addOptions(
                Object.entries(ticketTypes).map(([key, type]) => ({
                    label: type.label,
                    value: key,
                    description: `Open a ${type.label} ticket`
                }))
            );

        panelMessage = await panelChannel.send({
            embeds: [embed],
            components: [
                new ActionRowBuilder().addComponents(menu)
            ]
        });

        fs.writeFileSync(
            panelFile,
            JSON.stringify({ messageId: panelMessage.id }, null, 2)
        );

        console.log('Cure Leaks ticket panel created!');
    } else {
        console.log('Existing ticket panel found!');
    }
}


// CREATE REGULAR TICKET
async function createTicket(interaction) {
    const key = interaction.values[0];
    const type = ticketTypes[key];

    if (!type) {
        return interaction.reply({
            content: 'That ticket type is not available.',
            flags: MessageFlags.Ephemeral
        });
    }

    await interaction.deferReply({
        flags: MessageFlags.Ephemeral
    });

    const guild = interaction.guild;
    const member = interaction.member;

    const existing = guild.channels.cache.find(channel =>
        channel.type === ChannelType.GuildText &&
        channel.topic?.includes(`ticket-owner:${member.id}`) &&
        channel.topic?.includes(`ticket-type:${key}`)
    );

    if (existing) {
        return interaction.editReply({
            content: `You already have an open ticket of this type: ${existing}`
        });
    }

    const categoryId = getCategoryId(key);

    const category = categoryId
        ? await guild.channels.fetch(categoryId).catch(() => null)
        : null;

    if (!category || category.type !== ChannelType.GuildCategory) {
        return interaction.editReply({
            content: 'The ticket category could not be found. Please contact staff.'
        });
    }

    const accessRoles = getAccessRoleIds(type);

    const permissionOverwrites = [
        {
            id: guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel]
        },
        {
            id: member.id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles,
                PermissionFlagsBits.EmbedLinks
            ]
        },
        {
            id: interaction.client.user.id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.AttachFiles
            ]
        }
    ];

    for (const roleId of accessRoles) {
        permissionOverwrites.push({
            id: roleId,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles
            ]
        });
    }

    const channel = await guild.channels.create({
        name: `${key}-${cleanUsername(member.user.username)}`,
        type: ChannelType.GuildText,
        parent: category.id,
        topic: `ticket-owner:${member.id};ticket-type:${key};claimed-by:none`,
        permissionOverwrites
    });

    const embed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle(`⚡ ${type.label.toUpperCase()}`)
        .setDescription(
            `Welcome ${member}!\n\n` +
            'Your private ticket has been created. Please explain what you need help with.\n\n' +
            'A team member will assist you as soon as possible.'
        )
        .setFooter({ text: 'CURE LEAKS ⚡' })
        .setTimestamp();

    const buttons = [
        new ButtonBuilder()
            .setCustomId('cure_ticket_claim')
            .setLabel('Claim')
            .setEmoji('🙋')
            .setStyle(ButtonStyle.Primary)
    ];

    if (key === 'purchase') {
        buttons.push(
            new ButtonBuilder()
                .setCustomId('cure_ticket_sold')
                .setLabel('Mark as Sold')
                .setEmoji('💰')
                .setStyle(ButtonStyle.Success)
        );
    }

    buttons.push(
        new ButtonBuilder()
            .setCustomId('cure_ticket_close')
            .setLabel('Close Ticket')
            .setEmoji('🔒')
            .setStyle(ButtonStyle.Danger)
    );

    await channel.send({
        content: `${member} ${accessRoles.map(id => `<@&${id}>`).join(' ')}`,
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(buttons)
        ],
        allowedMentions: {
            users: [member.id],
            roles: accessRoles
        }
    });

    await ai.greetTicket(channel).catch(error => {
        console.error('AI regular ticket greeting failed:', error);
    });

    await interaction.editReply({
        content: `Your ticket has been created: ${channel}`
    });

    console.log(`Ticket created: ${channel.name}`);
}


// CREATE PRODUCT PURCHASE TICKET
async function createProductPurchaseTicket(interaction, productId) {
    await interaction.deferReply({
        flags: MessageFlags.Ephemeral
    });

    const product = database.getListing(Number(productId));

    if (!product || product.guild_id !== interaction.guild.id) {
        return interaction.editReply({
            content: 'That product listing could not be found.'
        });
    }

    if (
        !['available', 'limited'].includes(product.availability) ||
        getStock(product) <= 0
    ) {
        return interaction.editReply({
            content: 'This product is currently unavailable or out of stock.'
        });
    }

    const buyer = await interaction.guild.members.fetch(interaction.user.id);

    const seller = await interaction.guild.members.fetch(product.seller_id)
        .catch(() => null);

    if (!seller || !hasRole(seller, config.roles.seller)) {
        return interaction.editReply({
            content: 'This seller is no longer approved. Please contact staff.'
        });
    }

    if (buyer.id === seller.id) {
        return interaction.editReply({
            content: 'You cannot purchase your own listing.'
        });
    }

    const existing = interaction.guild.channels.cache.find(channel =>
        channel.type === ChannelType.GuildText &&
        channel.topic?.includes(`ticket-owner:${buyer.id}`) &&
        channel.topic?.includes('ticket-type:purchase')
    );

    if (existing) {
        return interaction.editReply({
            content: `You already have an open purchase ticket: ${existing}`
        });
    }

    const type = ticketTypes.purchase;

    if (!type) {
        return interaction.editReply({
            content: 'Purchase tickets are not configured.'
        });
    }

    const categoryId = getCategoryId('purchase');

    const category = categoryId
        ? await interaction.guild.channels.fetch(categoryId).catch(() => null)
        : null;

    if (!category || category.type !== ChannelType.GuildCategory) {
        return interaction.editReply({
            content: 'The purchase ticket category could not be found. Please contact staff.'
        });
    }

    const accessRoles = getAccessRoleIds(type);

    const permissionOverwrites = [
        {
            id: interaction.guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel]
        },
        ...[buyer.id, seller.id].map(id => ({
            id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles,
                PermissionFlagsBits.EmbedLinks
            ]
        })),
        {
            id: interaction.client.user.id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.AttachFiles
            ]
        },
        ...accessRoles.map(id => ({
            id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles
            ]
        }))
    ];

    const channel = await interaction.guild.channels.create({
        name: `purchase-${cleanUsername(buyer.user.username)}`,
        type: ChannelType.GuildText,
        parent: category.id,
        topic:
            `ticket-owner:${buyer.id};` +
            `ticket-type:purchase;` +
            `claimed-by:none;` +
            `product-id:${product.id ?? product.product_id};` +
            `product-seller:${seller.id}`,
        permissionOverwrites
    });

    const price = (product.price_cents / 100).toFixed(2);

    const embed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle('⚡ CURE LEAKS | PRODUCT PURCHASE')
        .setDescription(
            `Welcome ${buyer}!\n\n` +
            'Your purchase ticket has been created.\n' +
            'The seller has been notified and can assist you here.'
        )
        .addFields(
            {
                name: 'Product',
                value: product.name,
                inline: true
            },
            {
                name: 'Price',
                value: `$${price}`,
                inline: true
            },
            {
                name: 'Seller',
                value: `${seller}`,
                inline: true
            },
            {
                name: 'Available Stock',
                value: String(getStock(product)),
                inline: true
            },
            {
                name: 'Description',
                value: product.description || 'No description provided.',
                inline: false
            }
        )
        .setFooter({ text: 'CURE LEAKS ⚡' })
        .setTimestamp();

    const buttons = [
        new ButtonBuilder()
            .setCustomId('cure_ticket_claim')
            .setLabel('Claim')
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId('cure_ticket_sold')
            .setLabel('Mark as Sold')
            .setEmoji('💰')
            .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
            .setCustomId('cure_ticket_close')
            .setLabel('Close Ticket')
            .setStyle(ButtonStyle.Danger)
    ];

    await channel.send({
        content:
            `${buyer} ${seller} ` +
            accessRoles.map(id => `<@&${id}>`).join(' '),
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(buttons)
        ],
        allowedMentions: {
            users: [buyer.id, seller.id],
            roles: accessRoles
        }
    });

    sellerResponse.startTimer(channel, seller.id);

    await ai.greetTicket(channel).catch(error => {
        console.error('AI purchase ticket greeting failed:', error);
    });

    await interaction.editReply({
        content: `Your purchase ticket is ready: ${channel}`
    });

    console.log(
        `Product purchase ticket created: ${product.name} | Buyer: ${buyer.user.tag} | Seller: ${seller.user.tag}`
    );
}


// CREATE PRODUCT INQUIRY TICKET
async function createProductInquiryTicket(interaction, productId) {
    await interaction.deferReply({
        flags: MessageFlags.Ephemeral
    });

    const product = database.getListing(Number(productId));

    if (!product || product.guild_id !== interaction.guild.id) {
        return interaction.editReply({
            content: 'That product listing could not be found.'
        });
    }

    const buyer = await interaction.guild.members.fetch(interaction.user.id);

    const seller = await interaction.guild.members.fetch(product.seller_id)
        .catch(() => null);

    if (!seller || !hasRole(seller, config.roles.seller)) {
        return interaction.editReply({
            content: 'This seller is no longer approved. Please contact staff.'
        });
    }

    if (buyer.id === seller.id) {
        return interaction.editReply({
            content: 'You cannot inquire about your own listing.'
        });
    }

    const existing = interaction.guild.channels.cache.find(channel =>
        channel.type === ChannelType.GuildText &&
        channel.topic?.includes(`ticket-owner:${buyer.id}`) &&
        channel.topic?.includes(`ticket-type:general`) &&
        channel.topic?.includes(`product-id:${product.id ?? product.product_id}`)
    );

    if (existing) {
        return interaction.editReply({
            content: `You already have an open inquiry for this listing: ${existing}`
        });
    }

    const type = ticketTypes.general;

    if (!type) {
        return interaction.editReply({
            content: 'General inquiry tickets are not configured.'
        });
    }

    const categoryId = getCategoryId('general');

    const category = categoryId
        ? await interaction.guild.channels.fetch(categoryId).catch(() => null)
        : null;

    if (!category || category.type !== ChannelType.GuildCategory) {
        return interaction.editReply({
            content: 'The general ticket category could not be found. Please contact staff.'
        });
    }

    const accessRoles = getAccessRoleIds(type);

    const permissionOverwrites = [
        {
            id: interaction.guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel]
        },
        ...[buyer.id, seller.id].map(id => ({
            id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles,
                PermissionFlagsBits.EmbedLinks
            ]
        })),
        {
            id: interaction.client.user.id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.AttachFiles
            ]
        },
        ...accessRoles.map(id => ({
            id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles
            ]
        }))
    ];

    const productKey = product.id ?? product.product_id;

    const channel = await interaction.guild.channels.create({
        name: `inquire-${cleanUsername(buyer.user.username)}`,
        type: ChannelType.GuildText,
        parent: category.id,
        topic:
            `ticket-owner:${buyer.id};` +
            `ticket-type:general;` +
            `claimed-by:none;` +
            `product-id:${productKey};` +
            `product-seller:${seller.id}`,
        permissionOverwrites
    });

    const price = (product.price_cents / 100).toFixed(2);

    const embed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle('⚡ CURE LEAKS | PRODUCT INQUIRY')
        .setDescription(
            `Welcome ${buyer}!\n\n` +
            'Your inquiry ticket has been created. Ask any questions you have about this product here.\n\n' +
            `The seller ${seller} has been notified and can assist you.`
        )
        .addFields(
            {
                name: 'Product',
                value: product.name,
                inline: true
            },
            {
                name: 'Price',
                value: `$${price}`,
                inline: true
            },
            {
                name: 'Seller',
                value: `${seller}`,
                inline: true
            },
            {
                name: 'Availability',
                value: getStock(product) > 0
                    ? `${getStock(product)} available`
                    : 'Currently out of stock',
                inline: true
            },
            {
                name: 'Description',
                value: product.description || 'No description provided.',
                inline: false
            }
        )
        .setFooter({ text: 'CURE LEAKS ⚡' })
        .setTimestamp();

    const buttons = [
        new ButtonBuilder()
            .setCustomId('cure_ticket_claim')
            .setLabel('Claim')
            .setEmoji('🙋')
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId('cure_ticket_close')
            .setLabel('Close Ticket')
            .setEmoji('🔒')
            .setStyle(ButtonStyle.Danger)
    ];

    await channel.send({
        content:
            `${buyer} ${seller} ` +
            accessRoles.map(id => `<@&${id}>`).join(' '),
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(buttons)
        ],
        allowedMentions: {
            users: [buyer.id, seller.id],
            roles: accessRoles
        }
    });

    sellerResponse.startTimer(channel, seller.id);

    await ai.greetTicket(channel).catch(error => {
        console.error('AI product inquiry greeting failed:', error);
    });

    await interaction.editReply({
        content: `Your product inquiry ticket is ready: ${channel}`
    });

    console.log(
        `Product inquiry created: ${product.name} | Buyer: ${buyer.user.tag} | Seller: ${seller.user.tag}`
    );
}


// OPEN SALE FORM
async function openSaleForm(interaction) {
    const channel = interaction.channel;
    const { ownerId, key, claimedBy } = getTicketDetails(channel);

    if (!ownerId || key !== 'purchase') {
        return interaction.reply({
            content: 'This is not a valid purchase ticket.',
            flags: MessageFlags.Ephemeral
        });
    }

    if (!claimedBy || claimedBy === 'none') {
        return interaction.reply({
            content: 'A seller must claim this ticket before marking it sold.',
            flags: MessageFlags.Ephemeral
        });
    }

    const sellerMember = await interaction.guild.members.fetch(claimedBy)
        .catch(() => null);

    if (!sellerMember || !hasRole(sellerMember, config.roles.seller)) {
        return interaction.reply({
            content: 'The person who claimed this ticket does not have the Seller role.',
            flags: MessageFlags.Ephemeral
        });
    }

    const canRecord =
        interaction.user.id === claimedBy ||
        hasManagementAccess(interaction.member);

    if (!canRecord) {
        return interaction.reply({
            content: 'Only the assigned seller or Management can record this sale.',
            flags: MessageFlags.Ephemeral
        });
    }

    const existingSale = database.db.prepare(`
        SELECT id FROM sales
        WHERE ticket_channel_id = ? AND status = 'completed'
    `).get(channel.id);

    if (existingSale) {
        return interaction.reply({
            content: 'This purchase ticket has already been marked as sold.',
            flags: MessageFlags.Ephemeral
        });
    }

    const modal = new ModalBuilder()
        .setCustomId('cure_ticket_sale_modal')
        .setTitle('Record Completed Sale');

    const productInput = new TextInputBuilder()
        .setCustomId('sale_product')
        .setLabel('Product Name')
        .setPlaceholder('Enter the product purchased')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(100);

    const amountInput = new TextInputBuilder()
        .setCustomId('sale_amount')
        .setLabel('Sale Amount (USD)')
        .setPlaceholder('Example: 45.00')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(12);

    const paymentInput = new TextInputBuilder()
        .setCustomId('sale_payment')
        .setLabel('Payment Method')
        .setPlaceholder('Example: Cash App, PayPal, Venmo')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(50);

    modal.addComponents(
        new ActionRowBuilder().addComponents(productInput),
        new ActionRowBuilder().addComponents(amountInput),
        new ActionRowBuilder().addComponents(paymentInput)
    );

    await interaction.showModal(modal);
}


// RECORD SALE AND POST PUBLIC EMBED
async function submitSale(interaction) {
    const channel = interaction.channel;
    const {
        ownerId,
        key,
        claimedBy,
        productId
    } = getTicketDetails(channel);

    if (!ownerId || key !== 'purchase' || !claimedBy || claimedBy === 'none') {
        return interaction.reply({
            content: 'This purchase ticket is no longer valid.',
            flags: MessageFlags.Ephemeral
        });
    }

    const sellerMember = await interaction.guild.members.fetch(claimedBy)
        .catch(() => null);

    if (!sellerMember || !hasRole(sellerMember, config.roles.seller)) {
        return interaction.reply({
            content: 'The assigned seller does not have the Seller role.',
            flags: MessageFlags.Ephemeral
        });
    }

    const canRecord =
        interaction.user.id === claimedBy ||
        hasManagementAccess(interaction.member);

    if (!canRecord) {
        return interaction.reply({
            content: 'Only the assigned seller or Management can record this sale.',
            flags: MessageFlags.Ephemeral
        });
    }

    const productName = interaction.fields.getTextInputValue('sale_product').trim();
    const amountText = interaction.fields.getTextInputValue('sale_amount').trim();
    const paymentMethod = interaction.fields.getTextInputValue('sale_payment').trim();

    if (!/^\d+(\.\d{1,2})?$/.test(amountText)) {
        return interaction.reply({
            content: 'Enter a valid sale amount, such as 45 or 45.00.',
            flags: MessageFlags.Ephemeral
        });
    }

    const amountCents = Math.round(Number(amountText) * 100);

    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
        return interaction.reply({
            content: 'The sale amount must be greater than zero.',
            flags: MessageFlags.Ephemeral
        });
    }

    const existingSale = database.db.prepare(`
        SELECT id FROM sales
        WHERE ticket_channel_id = ? AND status = 'completed'
    `).get(channel.id);

    if (existingSale) {
        return interaction.reply({
            content: 'This ticket has already been recorded as sold.',
            flags: MessageFlags.Ephemeral
        });
    }

    await interaction.deferReply({
        flags: MessageFlags.Ephemeral
    });

    const buyer = await interaction.guild.members.fetch(ownerId);

    let result;

    try {
        result = database.logSale({
            guildId: interaction.guild.id,
            sellerId: sellerMember.id,
            sellerTag: sellerMember.user.tag,
            buyerId: buyer.id,
            buyerTag: buyer.user.tag,
            productName,
            amountCents,
            paymentMethod,
            ticketChannelId: channel.id,
            recordedById: interaction.user.id,
            recordedByTag: interaction.user.tag,
            productId: productId ? Number(productId) : null
        });
    } catch (error) {
        console.error('Sale recording failed:', error);

        return interaction.editReply({
            content: error.message?.toLowerCase().includes('stock')
                ? 'This product is out of stock. The sale was not recorded and no stock was deducted.'
                : 'There was a problem recording this sale. No stock was deducted.'
        });
    }

    if (result.alreadySold) {
        return interaction.editReply({
            content: 'This ticket has already been recorded as sold.'
        });
    }

    // STOP SELLER RESPONSE ESCALATION AFTER COMPLETED SALE
    sellerResponse.clearTimer(channel.id);

    // REFRESH STOREFRONT AFTER DATABASE STOCK UPDATE
    if (productId) {
        try {
            await storefront.refreshListing(
                interaction.client,
                Number(productId)
            );

            console.log(`Storefront listing #${productId} refreshed after sale.`);
        } catch (error) {
            console.error('Could not refresh storefront listing:', error);
        }
    }

    const amount = (amountCents / 100).toFixed(2);

    const saleEmbed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle('⚡ CURE LEAKS | PURCHASE COMPLETE')
        .setDescription(
            `This purchase has been marked as sold!\n\n` +
            `**Sale Amount**\n` +
            `$${amount}`
        )
        .addFields(
            {
                name: 'Buyer',
                value: `<@${buyer.id}>`,
                inline: true
            },
            {
                name: 'Seller',
                value: `<@${sellerMember.id}>`,
                inline: true
            },
            {
                name: 'Product',
                value: productName,
                inline: false
            },
            {
                name: 'Payment Method',
                value: paymentMethod,
                inline: true
            },
            {
                name: 'Seller Earnings',
                value: `$${amount}`,
                inline: true
            },
            {
                name: 'Commission',
                value: '$0.00',
                inline: true
            },
            {
                name: 'Recorded By',
                value: `<@${interaction.user.id}>`,
                inline: false
            }
        )
        .setFooter({
            text: `Sale #${result.saleId} • CURE LEAKS ⚡`
        })
        .setTimestamp();

    await channel.send({
        embeds: [saleEmbed]
    });

    // AUTOMATIC CUSTOMER ROLE + REVIEW INVITATION
    const customerRoleAssigned = await reviews.giveCustomerRole(
        interaction.guild,
        buyer.id
    );

    if (customerRoleAssigned) {
        console.log(`Customer role assigned to ${buyer.user.tag}`);
    } else {
        console.error(`Could not assign Customer role to ${buyer.user.tag}`);
    }

    await reviews.sendReviewPrompt(
        channel,
        result.saleId,
        buyer.id
    );

    const messages = await channel.messages.fetch({ limit: 50 });

    const controlMessage = messages.find(message =>
        message.author.id === interaction.client.user.id &&
        message.components.some(row =>
            row.components.some(component =>
                component.customId === 'cure_ticket_sold'
            )
        )
    );

    if (controlMessage) {
        const updatedRows = controlMessage.components
            .map(row => {
                const remaining = row.components.filter(
                    component => component.customId !== 'cure_ticket_sold'
                );

                if (!remaining.length) return null;

                return new ActionRowBuilder().addComponents(
                    remaining.map(component =>
                        ButtonBuilder.from(component)
                    )
                );
            })
            .filter(Boolean);

        await controlMessage.edit({
            components: updatedRows
        });
    }

    if (config.channels.sellerLogs) {
        const logsChannel = await interaction.guild.channels.fetch(
            config.channels.sellerLogs
        ).catch(() => null);

        if (logsChannel && logsChannel.isTextBased()) {
            await logsChannel.send({
                embeds: [saleEmbed]
            });
        }
    }

    await interaction.editReply({
        content:
            `Sale #${result.saleId} recorded successfully! ` +
            'The public sale embed has been posted and the storefront stock has been updated.'
    });

    console.log(
        `Sale recorded: #${result.saleId} | ${sellerMember.user.tag} | $${amount}`
    );
}


// HANDLE CLAIM, SOLD AND CLOSE BUTTONS
async function handleTicketButton(interaction) {
    const channel = interaction.channel;

    if (!channel || !channel.topic?.includes('ticket-owner:')) return;

    const { ownerId, key, claimedBy } = getTicketDetails(channel);
    const type = ticketTypes[key];

    if (!ownerId || !type) return;

    const accessRoles = getAccessRoleIds(type);

    const isStaff = accessRoles.some(roleId =>
        hasRole(interaction.member, roleId)
    ) || hasManagementAccess(interaction.member);

    if (interaction.customId === 'cure_ticket_claim') {
        if (!isStaff) {
            return interaction.reply({
                content: 'You do not have permission to claim this ticket.',
                flags: MessageFlags.Ephemeral
            });
        }

        if (claimedBy && claimedBy !== 'none') {
            return interaction.reply({
                content: 'This ticket has already been claimed.',
                flags: MessageFlags.Ephemeral
            });
        }

        await channel.setTopic(
            channel.topic.replace(
                'claimed-by:none',
                `claimed-by:${interaction.user.id}`
            )
        );

        database.logStaffAction({
            guildId: interaction.guild.id,
            staffId: interaction.user.id,
            staffTag: interaction.user.tag,
            action: 'ticket_claimed',
            ticketChannelId: channel.id,
            ticketName: channel.name,
            ticketOwnerId: ownerId
        });

        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setDescription(`🙋 This ticket has been claimed by ${interaction.user}.`);

        await interaction.reply({ embeds: [embed] });
        return;
    }

    if (interaction.customId === 'cure_ticket_sold') {
        await openSaleForm(interaction);
        return;
    }

    if (interaction.customId === 'cure_ticket_close') {
        if (interaction.user.id !== ownerId && !isStaff) {
            return interaction.reply({
                content: 'Only the ticket creator or authorized staff can close this ticket.',
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferReply();

        if (isStaff) {
            database.logStaffAction({
                guildId: interaction.guild.id,
                staffId: interaction.user.id,
                staffTag: interaction.user.tag,
                action: 'ticket_closed',
                ticketChannelId: channel.id,
                ticketName: channel.name,
                ticketOwnerId: ownerId
            });
        }

        const messages = await channel.messages.fetch({ limit: 100 });

        const transcript = [...messages.values()]
            .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
            .map(message => {
                const time = new Date(message.createdTimestamp).toISOString();
                const content = message.content || '[No text content]';

                const attachments = [...message.attachments.values()]
                    .map(file => file.url)
                    .join(' ');

                const embeds = message.embeds
                    .map(embed => embed.title || '[Embed]')
                    .join(' ');

                return `[${time}] ${message.author.tag}: ${content} ${attachments} ${embeds}`;
            })
            .join('\n');

        const file = new AttachmentBuilder(
            Buffer.from(transcript || 'No messages recorded.', 'utf8'),
            { name: `${channel.name}-transcript.txt` }
        );

        const logsChannel = await interaction.guild.channels.fetch(
            config.channels.staffLogs
        ).catch(() => null);

        if (logsChannel && logsChannel.isTextBased()) {
            await logsChannel.send({
                content:
                    `🔒 **Ticket Closed**\n` +
                    `Ticket: **${channel.name}**\n` +
                    `Created by: <@${ownerId}>\n` +
                    `Closed by: ${interaction.user}`,
                files: [file]
            });
        }

        await interaction.editReply(
            'Ticket closed. Transcript saved to staff logs.'
        );

        sellerResponse.clearTimer(channel.id);

        await channel.delete('Ticket closed');
    }
}


// REGISTER TICKET INTERACTIONS
function registerTicketInteractions(client) {
    client.on('interactionCreate', async interaction => {
        try {
            if (
                interaction.isStringSelectMenu() &&
                interaction.customId === 'cure_ticket_create'
            ) {
                await createTicket(interaction);
                return;
            }

            if (
                interaction.isButton() &&
                interaction.customId.startsWith('cure_store_purchase:')
            ) {
                const productId = interaction.customId.split(':')[1];

                if (!/^\d+$/.test(productId || '')) {
                    return interaction.reply({
                        content: 'Invalid product listing.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                await createProductPurchaseTicket(interaction, productId);
                return;
            }

            if (
                interaction.isButton() &&
                interaction.customId.startsWith('cure_store_inquire:')
            ) {
                const productId = interaction.customId.split(':')[1];

                if (!/^\d+$/.test(productId || '')) {
                    return interaction.reply({
                        content: 'Invalid product listing.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                await createProductInquiryTicket(interaction, productId);
                return;
            }

            if (
                interaction.isButton() &&
                [
                    'cure_ticket_claim',
                    'cure_ticket_sold',
                    'cure_ticket_close'
                ].includes(interaction.customId)
            ) {
                await handleTicketButton(interaction);
                return;
            }

            if (
                interaction.isModalSubmit() &&
                interaction.customId === 'cure_ticket_sale_modal'
            ) {
                await submitSale(interaction);
            }
        } catch (error) {
            console.error('Ticket interaction error:', error);

            const reply = {
                content: 'Something went wrong with that ticket action. Please contact staff.',
                flags: MessageFlags.Ephemeral
            };

            if (interaction.deferred || interaction.replied) {
                await interaction.followUp(reply).catch(() => {});
            } else {
                await interaction.reply(reply).catch(() => {});
            }
        }
    });
}


module.exports = {
    setupTickets,
    registerTicketInteractions
};
