
const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    SlashCommandBuilder,
    MessageFlags,
    ChannelType,
    PermissionFlagsBits
} = require('discord.js');

const config = require('../config.json');
const database = require('../database/database');
const reviews = require('./reviews');

const VIP_PRICE = 15;
const VIP_DAYS = 30;

const APPROVAL_ROLES = [
    config.roles.management,
    config.roles.owner,
    config.roles.admin
].filter(Boolean);

const VIP_MANAGER_ROLE = config.roles.vipManager;

const vipCommands = [
    new SlashCommandBuilder()
        .setName('givevip')
        .setDescription('Manually give a member VIP for 30 days.')
        .addUserOption(option =>
            option.setName('member')
                .setDescription('Member receiving VIP')
                .setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName('removevip')
        .setDescription('Remove a member VIP subscription.')
        .addUserOption(option =>
            option.setName('member')
                .setDescription('Member losing VIP')
                .setRequired(true)
        )
].map(command => command.toJSON());

function hasRole(member, roleId) {
    return Boolean(roleId && member.roles.cache.has(roleId));
}

function canApprovePayment(member) {
    return APPROVAL_ROLES.some(roleId => hasRole(member, roleId));
}

function canManageVip(member) {
    return hasRole(member, VIP_MANAGER_ROLE);
}

function createVipPanel() {
    const embed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle('CURE LEAKS VIP ⚡')
        .setDescription(
            '**Become a VIP member!**\n\n' +
            'Unlock VIP access in Cure Leaks with a monthly subscription.\n\n' +
            `**Subscription Price:** $${VIP_PRICE.toFixed(2)}\n` +
            `**Duration:** ${VIP_DAYS} Days\n` +
            '**Renewal:** Available\n\n' +
            'Click the button below to open your private VIP purchase ticket. ' +
            'Your VIP role will be added after payment is confirmed by Management.'
        )
        .setFooter({ text: 'CURE LEAKS ⚡' });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('cure_vip_subscribe')
            .setLabel(`Subscribe for $${VIP_PRICE}`)
            .setStyle(ButtonStyle.Primary)
    );

    return { embeds: [embed], components: [row] };
}


// CREATE VIP PURCHASE TICKET
async function createVipTicket(interaction) {
    const guild = interaction.guild;
    const member = interaction.member;

    const existing = guild.channels.cache.find(channel =>
        channel.type === ChannelType.GuildText &&
        channel.topic?.includes(`vip-owner:${member.id}`) &&
        channel.topic?.includes('vip-subscription:pending')
    );

    if (existing) {
        return interaction.reply({
            content: `You already have an open VIP ticket: ${existing}`,
            flags: MessageFlags.Ephemeral
        });
    }

    // Uses the new VIP category ID from config.json.
    const categoryId = config.tickets.types.vip.category;

    const category = await guild.channels.fetch(categoryId).catch(() => null);

    if (!category || category.type !== ChannelType.GuildCategory) {
        return interaction.reply({
            content: 'The VIP purchase category could not be found. Please contact Management.',
            flags: MessageFlags.Ephemeral
        });
    }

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
                PermissionFlagsBits.AttachFiles
            ]
        },
        {
            id: interaction.client.user.id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.ManageChannels
            ]
        }
    ];

    for (const roleId of APPROVAL_ROLES) {
        permissionOverwrites.push({
            id: roleId,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory
            ]
        });
    }

    const channel = await guild.channels.create({
        name: `vip-${member.user.username}`
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, '-')
            .slice(0, 90),
        type: ChannelType.GuildText,
        parent: category.id,
        topic: `vip-owner:${member.id};vip-subscription:pending`,
        permissionOverwrites
    });

    const embed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle('VIP Subscription Payment')
        .setDescription(
            `Hello ${member}!\n\n` +
            '**Your VIP subscription details:**\n' +
            `Price: **$${VIP_PRICE.toFixed(2)}**\n` +
            `Duration: **${VIP_DAYS} Days**\n\n` +
            'Please follow the payment instructions provided by Management. ' +
            'Your VIP role will be granted once your payment is confirmed.'
        )
        .setFooter({ text: 'CURE LEAKS ⚡' });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('cure_vip_confirm_payment')
            .setLabel('Confirm Payment')
            .setStyle(ButtonStyle.Success)
    );

    await channel.send({
        content: `${member}`,
        embeds: [embed],
        components: [row],
        allowedMentions: { users: [member.id] }
    });

    return interaction.reply({
        content: `Your VIP purchase ticket has been created: ${channel}`,
        flags: MessageFlags.Ephemeral
    });
}


// CONFIRM VIP PAYMENT
async function confirmVipPayment(interaction) {
    if (!canApprovePayment(interaction.member)) {
        return interaction.reply({
            content: 'Only Management, Owner, and Admin can confirm VIP payments.',
            flags: MessageFlags.Ephemeral
        });
    }

    const match = interaction.channel.topic?.match(/vip-owner:(\d+)/);

    if (!match || !interaction.channel.topic?.includes('vip-subscription:pending')) {
        return interaction.reply({
            content: 'This is not a pending VIP subscription ticket.',
            flags: MessageFlags.Ephemeral
        });
    }

    const userId = match[1];
    const guild = interaction.guild;

    await interaction.deferReply();

    const member = await guild.members.fetch(userId).catch(() => null);

    if (!member) {
        return interaction.editReply('The VIP customer could not be found.');
    }

    await member.roles.add(
        config.roles.vip,
        'VIP subscription payment confirmed'
    );

    // Automatically assign Customer role after confirmed VIP payment.
    const customerRoleAssigned = await reviews.giveCustomerRole(
        guild,
        member.id
    );

    console.log(
        customerRoleAssigned
            ? `Customer role assigned to ${member.user.tag}`
            : `Could not assign Customer role to ${member.user.tag}`
    );

    database.activateVipSubscription({
        guildId: guild.id,
        userId: member.id,
        userTag: member.user.tag,
        approvedById: interaction.user.id,
        approvedByTag: interaction.user.tag
    });

    const updatedSubscription = database.getVipSubscription(guild.id, userId);

    const expirationTimestamp = Math.floor(
        new Date(updatedSubscription.expires_at).getTime() / 1000
    );

    const updatedEmbed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle('VIP PAYMENT APPROVED')
        .setDescription(
            `VIP has been activated for ${member}!\n\n` +
            `**Approved By:** ${interaction.user}\n` +
            `**Subscription Expires:** <t:${expirationTimestamp}:F>\n` +
            `**Duration:** ${VIP_DAYS} Days\n\n` +
            'Thank you for supporting Cure Leaks!'
        )
        .setFooter({ text: 'CURE LEAKS ⚡' });

    await interaction.message.edit({
        embeds: [updatedEmbed],
        components: []
    });

    await interaction.editReply(
        `VIP successfully activated for ${member}.\nCustomer role assigned: ${customerRoleAssigned ? 'Yes' : 'No'}.`
    );

    await member.send({
        embeds: [
            new EmbedBuilder()
                .setColor('#FF1493')
                .setTitle('Your VIP Is Active! ⚡')
                .setDescription(
                    `Your Cure Leaks VIP subscription has been activated!\n\n` +
                    `**Expires:** <t:${expirationTimestamp}:F>\n` +
                    `**Duration:** ${VIP_DAYS} Days`
                )
                .setFooter({ text: 'CURE LEAKS ⚡' })
        ]
    }).catch(() => null);

    await interaction.channel.setTopic(
        `vip-owner:${userId};vip-subscription:approved`
    );
}


// GIVE VIP / REMOVE VIP COMMANDS
async function handleVipCommand(interaction) {
    if (!['givevip', 'removevip'].includes(interaction.commandName)) {
        return false;
    }

    if (!canManageVip(interaction.member)) {
        await interaction.reply({
            content: 'You do not have permission to use this command.',
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    const target = interaction.options.getMember('member');

    if (!target) {
        await interaction.reply({
            content: 'That member could not be found in the server.',
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    if (interaction.commandName === 'givevip') {
        await target.roles.add(
            config.roles.vip,
            'VIP manually granted'
        );

        // Manual VIP grants also receive the Customer role.
        const customerRoleAssigned = await reviews.giveCustomerRole(
            interaction.guild,
            target.id
        );

        database.activateVipSubscription({
            guildId: interaction.guild.id,
            userId: target.id,
            userTag: target.user.tag,
            approvedById: interaction.user.id,
            approvedByTag: interaction.user.tag
        });

        const subscription = database.getVipSubscription(
            interaction.guild.id,
            target.id
        );

        const expirationTimestamp = Math.floor(
            new Date(subscription.expires_at).getTime() / 1000
        );

        await interaction.reply({
            content:
                `VIP has been granted to ${target} for ${VIP_DAYS} days.\n` +
                `Expires: <t:${expirationTimestamp}:F>\n` +
                `Customer role assigned: ${customerRoleAssigned ? 'Yes' : 'No'}.`,
            flags: MessageFlags.Ephemeral
        });

        return true;
    }

    await target.roles.remove(
        config.roles.vip,
        'VIP manually removed'
    );

    database.removeVipSubscription(
        interaction.guild.id,
        target.id
    );

    await interaction.reply({
        content: `VIP has been removed from ${target}.`,
        flags: MessageFlags.Ephemeral
    });

    return true;
}


// HANDLE VIP BUTTONS
async function handleVipButton(interaction) {
    if (interaction.customId === 'cure_vip_subscribe') {
        await createVipTicket(interaction);
        return true;
    }

    if (interaction.customId === 'cure_vip_confirm_payment') {
        await confirmVipPayment(interaction);
        return true;
    }

    return false;
}


// PUBLISH VIP PANEL
async function publishVipPanel(client) {
    const channel = await client.channels.fetch(
        config.channels.vipPurchase
    ).catch(() => null);

    if (!channel || !channel.isTextBased()) {
        console.error('VIP purchase channel could not be found.');
        return;
    }

    const fs = require('fs');
    const path = require('path');
    const panelFile = path.join(__dirname, '..', 'vip-panel-message.json');

    let messageId = null;

    if (fs.existsSync(panelFile)) {
        try {
            messageId = JSON.parse(
                fs.readFileSync(panelFile, 'utf8')
            ).messageId;
        } catch {
            messageId = null;
        }
    }

    if (messageId) {
        const existing = await channel.messages.fetch(messageId).catch(() => null);

        if (existing) {
            await existing.edit(createVipPanel());
            return;
        }
    }

    const message = await channel.send(createVipPanel());

    fs.writeFileSync(
        panelFile,
        JSON.stringify({ messageId: message.id }, null, 2)
    );
}


// CHECK VIP EXPIRATIONS
async function checkVipExpirations(client) {
    const expired = database.getExpiredVipSubscriptions();

    for (const subscription of expired) {
        const guild = await client.guilds.fetch(
            subscription.guild_id
        ).catch(() => null);

        if (guild) {
            const member = await guild.members.fetch(
                subscription.user_id
            ).catch(() => null);

            if (member && member.roles.cache.has(config.roles.vip)) {
                await member.roles.remove(
                    config.roles.vip,
                    'VIP subscription expired'
                ).catch(console.error);
            }
        }

        // Customer role is intentionally kept after VIP expires.
        database.expireVipSubscription(
            subscription.guild_id,
            subscription.user_id
        );
    }
}


module.exports = {
    vipCommands,
    createVipPanel,
    publishVipPanel,
    handleVipButton,
    handleVipCommand,
    checkVipExpirations
};
