const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags
} = require('discord.js');

const config = require('../config.json');
const database = require('../database/database');

const SELLER_ROLE = config.roles.seller;

const MANAGEMENT_ROLES = [
    config.roles.owner,
    config.roles.management,
    config.roles.admin
].filter(Boolean);

const STATUS_CHOICES = [
    { name: 'Available', value: 'available' },
    { name: 'Limited', value: 'limited' },
    { name: 'Unavailable', value: 'unavailable' }
];

const STOREFRONT_CHOICES = [
    { name: 'Store', value: 'store' },
    { name: 'Shop', value: 'shop' }
];

function getStorefrontChannelId(storefront) {
    return storefront === 'shop'
        ? config.channels.shop
        : config.channels.store;
}

function getStorefrontName(channelId) {
    if (channelId === config.channels.shop) return 'Shop';
    return 'Store';
}

const storefrontCommands = [
    new SlashCommandBuilder()
        .setName('sell')
        .setDescription('Create a product listing in the Cure Leaks storefront.')
        .addStringOption(option =>
            option.setName('storefront')
                .setDescription('Choose where to post your listing.')
                .setRequired(true)
                .addChoices(...STOREFRONT_CHOICES)
        )
        .addStringOption(option =>
            option.setName('name')
                .setDescription('Product name.')
                .setRequired(true)
                .setMaxLength(100)
        )
        .addNumberOption(option =>
            option.setName('price')
                .setDescription('Product price in dollars.')
                .setRequired(true)
                .setMinValue(0.01)
        )
        .addStringOption(option =>
            option.setName('description')
                .setDescription('Describe your product.')
                .setRequired(true)
                .setMaxLength(1000)
        )
        .addStringOption(option =>
            option.setName('availability')
                .setDescription('Current product availability.')
                .setRequired(true)
                .addChoices(...STATUS_CHOICES)
        )
        .addAttachmentOption(option =>
            option.setName('photo1')
                .setDescription('First product photo.')
                .setRequired(false)
        )
        .addAttachmentOption(option =>
            option.setName('photo2')
                .setDescription('Second product photo.')
                .setRequired(false)
        )
        .addAttachmentOption(option =>
            option.setName('photo3')
                .setDescription('Third product photo.')
                .setRequired(false)
        )
        .addAttachmentOption(option =>
            option.setName('video')
                .setDescription('Product video.')
                .setRequired(false)
        ),

    new SlashCommandBuilder()
        .setName('editlisting')
        .setDescription('Edit one of your product listings.')
        .addIntegerOption(option =>
            option.setName('product_id')
                .setDescription('The listing ID.')
                .setRequired(true)
                .setMinValue(1)
        )
        .addStringOption(option =>
            option.setName('name')
                .setDescription('New product name.')
                .setRequired(false)
                .setMaxLength(100)
        )
        .addNumberOption(option =>
            option.setName('price')
                .setDescription('New price in dollars.')
                .setRequired(false)
                .setMinValue(0.01)
        )
        .addStringOption(option =>
            option.setName('description')
                .setDescription('New product description.')
                .setRequired(false)
                .setMaxLength(1000)
        )
        .addStringOption(option =>
            option.setName('availability')
                .setDescription('New availability.')
                .setRequired(false)
                .addChoices(...STATUS_CHOICES)
        )
        .addAttachmentOption(option =>
            option.setName('photo1')
                .setDescription('Replace media with this photo.')
                .setRequired(false)
        )
        .addAttachmentOption(option =>
            option.setName('photo2')
                .setDescription('Second replacement photo.')
                .setRequired(false)
        )
        .addAttachmentOption(option =>
            option.setName('photo3')
                .setDescription('Third replacement photo.')
                .setRequired(false)
        )
        .addAttachmentOption(option =>
            option.setName('video')
                .setDescription('Replacement video.')
                .setRequired(false)
        ),

    new SlashCommandBuilder()
        .setName('removelisting')
        .setDescription('Remove one of your product listings.')
        .addIntegerOption(option =>
            option.setName('product_id')
                .setDescription('The listing ID to remove.')
                .setRequired(true)
                .setMinValue(1)
        ),

    new SlashCommandBuilder()
        .setName('listings')
        .setDescription('View products listed in a Cure Leaks storefront.')
        .addStringOption(option =>
            option.setName('storefront')
                .setDescription('Choose which storefront to view.')
                .setRequired(false)
                .addChoices(...STOREFRONT_CHOICES)
        ),

    new SlashCommandBuilder()
        .setName('stock')
        .setDescription('View your own product listings and stock statuses.')
        .addStringOption(option =>
            option.setName('storefront')
                .setDescription('Choose which storefront to view.')
                .setRequired(false)
                .addChoices(...STOREFRONT_CHOICES)
        ),

    new SlashCommandBuilder()
        .setName('availability')
        .setDescription('Change the availability of a product.')
        .addIntegerOption(option =>
            option.setName('product_id')
                .setDescription('The listing ID.')
                .setRequired(true)
                .setMinValue(1)
        )
        .addStringOption(option =>
            option.setName('status')
                .setDescription('Choose the new availability.')
                .setRequired(true)
                .addChoices(...STATUS_CHOICES)
        )
].map(command => command.toJSON());

function isSeller(interaction) {
    return interaction.member.roles.cache.has(SELLER_ROLE);
}

function hasManagementAccess(interaction) {
    return MANAGEMENT_ROLES.some(roleId =>
        interaction.member.roles.cache.has(roleId)
    );
}

function canManageListing(interaction, listing) {
    return listing.seller_id === interaction.user.id ||
        hasManagementAccess(interaction);
}

function getProductId(listing) {
    return listing.product_id ?? listing.id;
}

function money(cents) {
    return `$${(cents / 100).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;
}

function statusLabel(status) {
    const labels = {
        available: '🟢 Available',
        limited: '🟡 Limited',
        unavailable: '🔴 Unavailable'
    };

    return labels[status] || 'Unknown';
}

function collectMedia(interaction) {
    const media = [];

    for (const name of ['photo1', 'photo2', 'photo3']) {
        const attachment = interaction.options.getAttachment(name);

        if (attachment) {
            if (!attachment.contentType?.startsWith('image/')) {
                throw new Error(`${name} must be an image file.`);
            }

            media.push({
                type: 'image',
                url: attachment.url,
                name: attachment.name
            });
        }
    }

    const video = interaction.options.getAttachment('video');

    if (video) {
        if (!video.contentType?.startsWith('video/')) {
            throw new Error('The video attachment must be a video file.');
        }

        media.push({
            type: 'video',
            url: video.url,
            name: video.name
        });
    }

    return media;
}

function buildListingEmbed(listing, sellerName) {
    const media = Array.isArray(listing.media) ? listing.media : [];
    const firstImage = media.find(item => item.type === 'image');
    const videos = media.filter(item => item.type === 'video');

    const embed = new EmbedBuilder()
        .setColor('#FF1493')
        .setTitle(`⚡ ${listing.name}`)
        .setDescription(listing.description || 'No description provided.')
        .addFields(
            {
                name: 'Price',
                value: money(listing.price_cents),
                inline: true
            },
            {
                name: 'Availability',
                value: statusLabel(listing.availability),
                inline: true
            },
            {
                name: 'Seller',
                value: sellerName,
                inline: true
            }
        )
        .setFooter({
            text: `CURE LEAKS ⚡ • Listing #${getProductId(listing)}`
        });

    if (firstImage) {
        embed.setImage(firstImage.url);
    }

    if (videos.length) {
        embed.addFields({
            name: 'Product Video',
            value: videos.map(item => `[▶ Watch video](${item.url})`).join('\n')
        });
    }

    const otherImages = media
        .filter(item => item.type === 'image' && item.url !== firstImage?.url)
        .map((item, index) => `[Photo ${index + 2}](${item.url})`);

    if (otherImages.length) {
        embed.addFields({
            name: 'More Photos',
            value: otherImages.join(' • ')
        });
    }

    return embed;
}function buildPurchaseRow(productId, availability) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`cure_store_purchase:${productId}`)
            .setLabel(
                availability === 'unavailable'
                    ? 'Currently Unavailable'
                    : 'Purchase'
            )
            .setEmoji('🛍️')
            .setStyle(
                availability === 'unavailable'
                    ? ButtonStyle.Secondary
                    : ButtonStyle.Success
            )
            .setDisabled(availability === 'unavailable')
    );
}

async function publishListing(client, listing) {
    const channelId = listing.store_channel_id || config.channels.store;
    const channel = await client.channels.fetch(channelId);

    if (!channel || !channel.isTextBased()) {
        throw new Error('The selected storefront channel could not be found.');
    }

    const seller = await client.users.fetch(listing.seller_id);
    const productId = getProductId(listing);

    const payload = {
        embeds: [buildListingEmbed(listing, seller.tag)],
        components: [
            buildPurchaseRow(productId, listing.availability)
        ]
    };

    if (listing.store_message_id && listing.store_channel_id) {
        try {
            const oldChannel = await client.channels.fetch(
                listing.store_channel_id
            );

            const oldMessage = await oldChannel.messages.fetch(
                listing.store_message_id
            );

            await oldMessage.edit(payload);
            return oldMessage;
        } catch {
            // If the old listing message was deleted, create a replacement.
        }
    }

    const message = await channel.send(payload);

    database.saveListingMessage(
        productId,
        listing.seller_id,
        channel.id,
        message.id
    );

    return message;
}

async function getListingOrReply(interaction, productId) {
    const listing = database.getListing(productId);

    if (!listing || listing.guild_id !== interaction.guildId) {
        await interaction.reply({
            content: 'That product listing could not be found.',
            flags: MessageFlags.Ephemeral
        });

        return null;
    }

    return listing;
}

async function handleSell(interaction, client) {
    if (!isSeller(interaction)) {
        return interaction.reply({
            content: 'Only approved Cure Leaks sellers can create listings.',
            flags: MessageFlags.Ephemeral
        });
    }

    const storefront = interaction.options.getString('storefront');
    const channelId = getStorefrontChannelId(storefront);

    if (!channelId) {
        return interaction.reply({
            content: 'That storefront channel is not configured.',
            flags: MessageFlags.Ephemeral
        });
    }

    let media;

    try {
        media = collectMedia(interaction);
    } catch (error) {
        return interaction.reply({
            content: error.message,
            flags: MessageFlags.Ephemeral
        });
    }

    const name = interaction.options.getString('name');
    const price = interaction.options.getNumber('price');
    const description = interaction.options.getString('description');
    const availability = interaction.options.getString('availability');

    const productId = database.createListing({
        guildId: interaction.guildId,
        sellerId: interaction.user.id,
        sellerTag: interaction.user.tag,
        name,
        description,
        priceCents: Math.round(price * 100),
        availability,
        media,
        storeChannelId: channelId
    });

    const listing = database.getListing(productId);

    await publishListing(client, listing);

    return interaction.reply({
        content: `Your listing **${name}** has been posted in <#${channelId}>.\nStorefront: **${storefront === 'shop' ? 'Shop' : 'Store'}**\nListing ID: **${productId}**`,
        flags: MessageFlags.Ephemeral
    });
}

async function handleEditListing(interaction, client) {
    const productId = interaction.options.getInteger('product_id');
    const listing = await getListingOrReply(interaction, productId);

    if (!listing) return;

    if (!canManageListing(interaction, listing)) {
        return interaction.reply({
            content: 'You can only edit your own listings.',
            flags: MessageFlags.Ephemeral
        });
    }

    if (!isSeller(interaction) && !hasManagementAccess(interaction)) {
        return interaction.reply({
            content: 'Only approved sellers and management can edit listings.',
            flags: MessageFlags.Ephemeral
        });
    }

    let newMedia;

    try {
        newMedia = collectMedia(interaction);
    } catch (error) {
        return interaction.reply({
            content: error.message,
            flags: MessageFlags.Ephemeral
        });
    }

    const name = interaction.options.getString('name') ?? listing.name;
    const description =
        interaction.options.getString('description') ?? listing.description;
    const price =
        interaction.options.getNumber('price') ?? listing.price_cents / 100;
    const availability =
        interaction.options.getString('availability') ?? listing.availability;

    const media = newMedia.length ? newMedia : listing.media;

    database.updateListing({
        productId,
        sellerId: listing.seller_id,
        name,
        description,
        priceCents: Math.round(price * 100),
        availability,
        media,
        storeChannelId: listing.store_channel_id,
        storeMessageId: listing.store_message_id
    });

    const updated = database.getListing(productId);
    await publishListing(client, updated);

    return interaction.reply({
        content: `Listing **#${productId}** has been updated.`,
        flags: MessageFlags.Ephemeral
    });
}

async function handleRemoveListing(interaction, client) {
    const productId = interaction.options.getInteger('product_id');
    const listing = await getListingOrReply(interaction, productId);

    if (!listing) return;

    if (!canManageListing(interaction, listing)) {
        return interaction.reply({
            content: 'You can only remove your own listings.',
            flags: MessageFlags.Ephemeral
        });
    }

    if (!isSeller(interaction) && !hasManagementAccess(interaction)) {
        return interaction.reply({
            content: 'Only approved sellers and management can remove listings.',
            flags: MessageFlags.Ephemeral
        });
    }

    if (listing.store_message_id && listing.store_channel_id) {
        try {
            const channel = await client.channels.fetch(
                listing.store_channel_id
            );

            const message = await channel.messages.fetch(
                listing.store_message_id
            );

            await message.delete();
        } catch {
            // The listing message may already have been deleted.
        }
    }

    database.deleteListing(productId, listing.seller_id);

    return interaction.reply({
        content: `Listing **#${productId}** has been removed.`,
        flags: MessageFlags.Ephemeral
    });
}

async function handleAvailability(interaction, client) {
    const productId = interaction.options.getInteger('product_id');
    const listing = await getListingOrReply(interaction, productId);

    if (!listing) return;

    if (!canManageListing(interaction, listing)) {
        return interaction.reply({
            content: 'You can only update your own listings.',
            flags: MessageFlags.Ephemeral
        });
    }

    if (!isSeller(interaction) && !hasManagementAccess(interaction)) {
        return interaction.reply({
            content: 'Only approved sellers and management can update availability.',
            flags: MessageFlags.Ephemeral
        });
    }

    const availability = interaction.options.getString('status');

    database.updateListing({
        productId,
        sellerId: listing.seller_id,
        name: listing.name,
        description: listing.description,
        priceCents: listing.price_cents,
        availability,
        media: listing.media,
        storeChannelId: listing.store_channel_id,
        storeMessageId: listing.store_message_id
    });

    const updated = database.getListing(productId);
    await publishListing(client, updated);

    return interaction.reply({
        content: `Listing **#${productId}** is now marked as **${availability}**.`,
        flags: MessageFlags.Ephemeral
    });
}async function handleListings(interaction, client, ownOnly = false) {
    const storefront = interaction.options.getString('storefront');
    const channelId = storefront
        ? getStorefrontChannelId(storefront)
        : null;

    let listings = ownOnly
        ? database.getSellerListings(interaction.user.id, channelId)
        : database.getAllListings(interaction.guildId, channelId);

    if (!listings.length) {
        return interaction.reply({
            content: ownOnly
                ? 'You do not have any product listings in that storefront yet.'
                : 'There are no product listings in that storefront yet.',
            flags: MessageFlags.Ephemeral
        });
    }

    const embeds = listings.slice(0, 10).map(listing =>
        new EmbedBuilder()
            .setColor('#FF1495')
            .setTitle(`⚡ ${listing.name}`)
            .setDescription(listing.description || 'No description provided.')
            .addFields(
                {
                    name: 'Listing ID',
                    value: String(getProductId(listing)),
                    inline: true
                },
                {
                    name: 'Price',
                    value: money(listing.price_cents),
                    inline: true
                },
                {
                    name: 'Availability',
                    value: statusLabel(listing.availability),
                    inline: true
                },
                {
                    name: 'Storefront',
                    value: getStorefrontName(listing.store_channel_id),
                    inline: true
                }
            )
            .setFooter({ text: 'CURE LEAKS ⚡' })
    );

    return interaction.reply({
        embeds,
        flags: MessageFlags.Ephemeral
    });
}

async function handleStorefrontCommand(interaction, client) {
    if (!interaction.isChatInputCommand()) return;

    switch (interaction.commandName) {
        case 'sell':
            return handleSell(interaction, client);

        case 'editlisting':
            return handleEditListing(interaction, client);

        case 'removelisting':
            return handleRemoveListing(interaction, client);

        case 'listings':
            return handleListings(interaction, client, false);

        case 'stock':
            if (!isSeller(interaction) && !hasManagementAccess(interaction)) {
                return interaction.reply({
                    content: 'Only approved sellers and management can view seller stock.',
                    flags: MessageFlags.Ephemeral
                });
            }

            return handleListings(interaction, client, true);

        case 'availability':
            return handleAvailability(interaction, client);

        default:
            return;
    }
}

module.exports = {
    storefrontCommands,
    handleStorefrontCommand
};