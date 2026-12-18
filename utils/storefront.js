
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

const CATEGORY_CHOICES = [
    { name: 'Discord Services', value: 'Discord Services' },
    { name: 'Graphics & Designs', value: 'Graphics & Designs' },
    { name: 'FiveM & Gaming', value: 'FiveM & Gaming' },
    { name: 'Custom Bundles', value: 'Custom Bundles' },
    { name: 'VIP Memberships', value: 'VIP Memberships' },
    { name: 'Other', value: 'Other' }
];

function getStorefrontChannelId(storefront) {
    return storefront === 'shop'
        ? config.channels.shop
        : config.channels.store;
}

function getStorefrontName(channelId) {
    return channelId === config.channels.shop ? 'Shop' : 'Store';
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
            option.setName('category')
                .setDescription('Choose your product category.')
                .setRequired(true)
                .addChoices(...CATEGORY_CHOICES)
        )
        .addStringOption(option =>
            option.setName('availability')
                .setDescription('Current product availability.')
                .setRequired(true)
                .addChoices(...STATUS_CHOICES)
        )
        .addIntegerOption(option =>
            option.setName('stock')
                .setDescription('How many units are available?')
                .setRequired(true)
                .setMinValue(1)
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
            option.setName('category')
                .setDescription('New product category.')
                .setRequired(false)
                .addChoices(...CATEGORY_CHOICES)
        )
        .addStringOption(option =>
            option.setName('availability')
                .setDescription('New availability.')
                .setRequired(false)
                .addChoices(...STATUS_CHOICES)
        )
        .addIntegerOption(option =>
            option.setName('stock')
                .setDescription('New stock quantity.')
                .setRequired(false)
                .setMinValue(0)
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
    return Boolean(
        SELLER_ROLE &&
        interaction.member?.roles?.cache?.has(SELLER_ROLE)
    );
}

function hasManagementAccess(interaction) {
    return MANAGEMENT_ROLES.some(roleId =>
        interaction.member?.roles?.cache?.has(roleId)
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

function getStock(listing) {
    return Number(listing.stock_quantity ?? 0);
}

function getEffectiveAvailability(listing) {
    return getStock(listing) <= 0
        ? 'unavailable'
        : listing.availability;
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

        if (!attachment) continue;

        if (!attachment.contentType?.startsWith('image/')) {
            throw new Error(`${name} must be an image file.`);
        }

        media.push({
            type: 'image',
            url: attachment.url,
            name: attachment.name
        });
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
    const stock = getStock(listing);
    const availability = getEffectiveAvailability(listing);

    const embed = new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle(`⚡ ${listing.name}`)
        .setDescription(listing.description || 'No description provided.')
        .addFields(
            {
                name: 'Category',
                value: listing.category || 'Other',
                inline: true
            },
            {
                name: 'Price',
                value: money(listing.price_cents),
                inline: true
            },
            {
                name: 'Availability',
                value: statusLabel(availability),
                inline: true
            },
            {
                name: 'Stock',
                value: stock > 0 ? `${stock} available` : 'Out of stock',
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
            value: videos.map(item =>
                `[▶ Watch video](${item.url})`
            ).join('\n')
        });
    }

    const otherImages = media
        .filter(item => item.type === 'image' && item.url !== firstImage?.url)
        .map((item, index) =>
            `[Photo ${index + 2}](${item.url})`
        );

    if (otherImages.length) {
        embed.addFields({
            name: 'More Photos',
            value: otherImages.join(' • ')
        });
    }

    return embed;
}

function buildPurchaseRow(productId, listing) {
    const unavailable = getEffectiveAvailability(listing) === 'unavailable';

    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`cure_store_inquire:${productId}`)
            .setLabel('Inquire')
            .setEmoji('💬')
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId(`cure_store_purchase:${productId}`)
            .setLabel(unavailable ? 'Currently Unavailable' : 'Purchase')
            .setEmoji('🛍️')
            .setStyle(unavailable ? ButtonStyle.Secondary : ButtonStyle.Success)
            .setDisabled(unavailable)
    );
}

/**
 * Publishes a listing or edits its existing Discord message.
 *
 * Existing messages are edited instead of reposted.
 * A replacement is only posted if Discord confirms the old message
 * no longer exists.
 */
async function publishListing(client, listing) {
    if (!listing) {
        throw new Error('A valid product listing is required.');
    }

    const productId = getProductId(listing);
    const channelId = listing.store_channel_id || config.channels.store;

    if (!productId) {
        throw new Error('The product listing ID is missing.');
    }

    const channel = await client.channels.fetch(channelId);

    if (!channel || !channel.isTextBased() || !channel.messages) {
        throw new Error('The selected storefront channel could not be found.');
    }

    const seller = await client.users.fetch(listing.seller_id);

    const payload = {
        embeds: [buildListingEmbed(listing, seller.tag)],
        components: [buildPurchaseRow(productId, listing)]
    };

    if (listing.store_message_id) {
        try {
            const oldChannelId = listing.store_channel_id || channelId;
            const oldChannel = await client.channels.fetch(oldChannelId);

            if (!oldChannel || !oldChannel.messages) {
                throw new Error('The original storefront channel is unavailable.');
            }

            const oldMessage = await oldChannel.messages.fetch(
                listing.store_message_id
            );

            await oldMessage.edit(payload);

            return oldMessage;
        } catch (error) {
            if (Number(error.code) !== 10008) {
                console.error(
                    `Could not edit existing listing #${productId}:`,
                    error
                );

                throw error;
            }

            console.warn(
                `Original message for listing #${productId} was deleted. Creating a replacement.`
            );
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

/**
 * Accepts either a listing object or a product ID.
 */
async function refreshListing(client, listingOrProductId) {
    let listing;

    if (
        listingOrProductId &&
        typeof listingOrProductId === 'object'
    ) {
        listing = listingOrProductId;
    } else {
        listing = database.getListing(Number(listingOrProductId));
    }

    if (!listing) {
        throw new Error('The product listing could not be found.');
    }

    return publishListing(client, listing);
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

    const storefrontChoice = interaction.options.getString('storefront');
    const channelId = getStorefrontChannelId(storefrontChoice);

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
    const category = interaction.options.getString('category');
    const availability = interaction.options.getString('availability');
    const stockQuantity = interaction.options.getInteger('stock');

    if (stockQuantity < 1) {
        return interaction.reply({
            content: 'Stock must be at least 1 when creating a listing.',
            flags: MessageFlags.Ephemeral
        });
    }

    try {
        const productId = database.createListing({
            guildId: interaction.guildId,
            sellerId: interaction.user.id,
            sellerTag: interaction.user.tag,
            name,
            description,
            category,
            priceCents: Math.round(price * 100),
            availability,
            stockQuantity,
            media,
            storeChannelId: channelId
        });

        const listing = database.getListing(productId);

        await publishListing(client, listing);

        return interaction.reply({
            content:
                `Your listing **${name}** has been posted in <#${channelId}>.\n` +
                `Storefront: **${storefrontChoice === 'shop' ? 'Shop' : 'Store'}**\n` +
                `Category: **${category}**\n` +
                `Listing ID: **${productId}**\n` +
                `Stock: **${stockQuantity}**`,
            flags: MessageFlags.Ephemeral
        });
    } catch (error) {
        console.error('Storefront create listing error:', error);

        return interaction.reply({
            content: 'There was a problem creating your listing. Please check the bot logs.',
            flags: MessageFlags.Ephemeral
        });
    }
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
    const category =
        interaction.options.getString('category') ?? listing.category ?? 'Other';
    const price =
        interaction.options.getNumber('price') ?? listing.price_cents / 100;
    const requestedAvailability =
        interaction.options.getString('availability');
    const stockQuantity = interaction.options.getInteger('stock');

    const media = newMedia.length ? newMedia : listing.media;

    const availability = stockQuantity === 0
        ? 'unavailable'
        : (requestedAvailability ?? listing.availability);

    const updateData = {
        productId,
        sellerId: listing.seller_id,
        name,
        description,
        category,
        priceCents: Math.round(price * 100),
        availability,
        media,
        storeChannelId: listing.store_channel_id,
        storeMessageId: listing.store_message_id
    };

    if (stockQuantity !== null) {
        updateData.stockQuantity = stockQuantity;
    }

    try {
        database.updateListing(updateData);

        const updated = database.getListing(productId);
        await publishListing(client, updated);

        return interaction.reply({
            content:
                `Listing **#${productId}** has been updated.\n` +
                `Category: **${updated.category || 'Other'}**\n` +
                `Stock: **${getStock(updated)}**\n` +
                `Availability: **${statusLabel(getEffectiveAvailability(updated))}**`,
            flags: MessageFlags.Ephemeral
        });
    } catch (error) {
        console.error('Storefront edit listing error:', error);

        return interaction.reply({
            content: 'There was a problem updating this listing. Please check the bot logs.',
            flags: MessageFlags.Ephemeral
        });
    }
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
        } catch (error) {
            console.warn('Could not delete storefront message:', error);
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

    if (availability !== 'unavailable' && getStock(listing) <= 0) {
        return interaction.reply({
            content: 'This listing has zero stock. Add stock with `/editlisting` before marking it available.',
            flags: MessageFlags.Ephemeral
        });
    }

    try {
        database.updateListing({
            productId,
            sellerId: listing.seller_id,
            availability
        });

        const updated = database.getListing(productId);
        await publishListing(client, updated);

        return interaction.reply({
            content: `Listing **#${productId}** is now marked as **${availability}**.`,
            flags: MessageFlags.Ephemeral
        });
    } catch (error) {
        console.error('Storefront availability error:', error);

        return interaction.reply({
            content: 'There was a problem updating availability.',
            flags: MessageFlags.Ephemeral
        });
    }
}

async function handleListings(interaction, ownOnly = false) {
    const storefrontChoice = interaction.options.getString('storefront');

    const channelId = storefrontChoice
        ? getStorefrontChannelId(storefrontChoice)
        : null;

    const listings = ownOnly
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
            .setColor('#00E5FF')
            .setTitle(`⚡ ${listing.name}`)
            .setDescription(listing.description || 'No description provided.')
            .addFields(
                {
                    name: 'Listing ID',
                    value: String(getProductId(listing)),
                    inline: true
                },
                {
                    name: 'Category',
                    value: listing.category || 'Other',
                    inline: true
                },
                {
                    name: 'Price',
                    value: money(listing.price_cents),
                    inline: true
                },
                {
                    name: 'Availability',
                    value: statusLabel(getEffectiveAvailability(listing)),
                    inline: true
                },
                {
                    name: 'Stock',
                    value: getStock(listing) > 0
                        ? `${getStock(listing)} available`
                        : 'Out of stock',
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
            return handleListings(interaction, false);

        case 'stock':
            if (!isSeller(interaction) && !hasManagementAccess(interaction)) {
                return interaction.reply({
                    content: 'Only approved sellers and management can view seller stock.',
                    flags: MessageFlags.Ephemeral
                });
            }

            return handleListings(interaction, true);

        case 'availability':
            return handleAvailability(interaction, client);

        default:
            return;
    }
}

module.exports = {
    storefrontCommands,
    handleStorefrontCommand,
    refreshListing,
    publishListing
};
