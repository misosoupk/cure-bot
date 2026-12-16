
const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    MessageFlags
} = require('discord.js');

const config = require('../config.json');
const database = require('../database/database');

const CUSTOMER_ROLE = config.roles.customer;
const REVIEWS_CHANNEL = config.channels.reviews;

// Review invitation button
function createReviewButton(saleId) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`cure_review_start:${saleId}`)
            .setLabel('Leave a Vouch')
            .setEmoji('⭐')
            .setStyle(ButtonStyle.Primary)
    );
}

// Give Customer role
async function giveCustomerRole(guild, userId) {
    try {
        const member = await guild.members.fetch(userId);

        if (!member.roles.cache.has(CUSTOMER_ROLE)) {
            await member.roles.add(CUSTOMER_ROLE, 'Completed a purchase or VIP subscription');
        }

        return true;
    } catch (error) {
        console.error('Could not assign Customer role:', error);
        return false;
    }
}

// Send review invitation
async function sendReviewPrompt(channel, saleId, buyerId) {
    return channel.send({
        content: `<@${buyerId}> your purchase is complete! Thank you for supporting Cure Leaks. You can leave a vouch below! 💗`,
        components: [createReviewButton(saleId)]
    });
}

// Check that the user is eligible to review this purchase
function getEligibleSale(saleId, guildId, userId) {
    return database.db.prepare(`
        SELECT * FROM sales
        WHERE id = ?
        AND guild_id = ?
        AND buyer_id = ?
        AND status = 'completed'
    `).get(saleId, guildId, userId);
}

// Handle review interactions
async function registerReviewInteractions(client) {
    client.on('interactionCreate', async interaction => {
        try {
            // START REVIEW
            if (
                interaction.isButton() &&
                interaction.customId.startsWith('cure_review_start:')
            ) {
                const saleId = Number(
                    interaction.customId.split(':')[1]
                );

                if (!Number.isSafeInteger(saleId) || saleId <= 0) {
                    return interaction.reply({
                        content: 'This review button is invalid.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const member = await interaction.guild.members.fetch(interaction.user.id);

                if (!member.roles.cache.has(CUSTOMER_ROLE)) {
                    return interaction.reply({
                        content: 'You need the Customer role to leave a vouch.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const sale = getEligibleSale(
                    saleId,
                    interaction.guildId,
                    interaction.user.id
                );

                if (!sale) {
                    return interaction.reply({
                        content: 'This purchase is not eligible for a review.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                if (database.getReviewBySale(saleId)) {
                    return interaction.reply({
                        content: 'You have already left a vouch for this purchase. 💗',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const ratingMenu = new StringSelectMenuBuilder()
                    .setCustomId(`cure_review_rating:${saleId}`)
                    .setPlaceholder('Choose your star rating')
                    .addOptions(
                        { label: '5 Stars - Amazing!', value: '5', emoji: '⭐' },
                        { label: '4 Stars - Great!', value: '4', emoji: '⭐' },
                        { label: '3 Stars - Good!', value: '3', emoji: '⭐' },
                        { label: '2 Stars - Okay', value: '2', emoji: '⭐' },
                        { label: '1 Star - Poor', value: '1', emoji: '⭐' }
                    );

                return interaction.reply({
                    content: 'How was your experience? Choose a rating below! 💗',
                    components: [
                        new ActionRowBuilder().addComponents(ratingMenu)
                    ],
                    flags: MessageFlags.Ephemeral
                });
            }

            // RATING SELECTED
            if (
                interaction.isStringSelectMenu() &&
                interaction.customId.startsWith('cure_review_rating:')
            ) {
                const saleId = Number(
                    interaction.customId.split(':')[1]
                );

                const member = await interaction.guild.members.fetch(interaction.user.id);

                if (!member.roles.cache.has(CUSTOMER_ROLE)) {
                    return interaction.reply({
                        content: 'You need the Customer role to leave a vouch.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const sale = getEligibleSale(
                    saleId,
                    interaction.guildId,
                    interaction.user.id
                );

                if (!sale || database.getReviewBySale(saleId)) {
                    return interaction.reply({
                        content: 'This purchase is no longer eligible for a review.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const rating = Number(interaction.values[0]);

                const modal = new ModalBuilder()
                    .setCustomId(`cure_review_modal:${saleId}:${rating}`)
                    .setTitle('Leave Your Vouch');

                const reviewInput = new TextInputBuilder()
                    .setCustomId('review_text')
                    .setLabel('Tell us about your experience')
                    .setPlaceholder('Write your review here...')
                    .setStyle(TextInputStyle.Paragraph)
                    .setMinLength(3)
                    .setMaxLength(1000)
                    .setRequired(true);

                modal.addComponents(
                    new ActionRowBuilder().addComponents(reviewInput)
                );

                return interaction.showModal(modal);
            }

            // REVIEW SUBMITTED
            if (
                interaction.isModalSubmit() &&
                interaction.customId.startsWith('cure_review_modal:')
            ) {
                const [, saleIdText, ratingText] = interaction.customId.split(':');

                const saleId = Number(saleIdText);
                const rating = Number(ratingText);

                if (
                    !Number.isSafeInteger(saleId) ||
                    saleId <= 0 ||
                    !Number.isInteger(rating) ||
                    rating < 1 ||
                    rating > 5
                ) {
                    return interaction.reply({
                        content: 'Invalid review information.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const member = await interaction.guild.members.fetch(interaction.user.id);

                if (!member.roles.cache.has(CUSTOMER_ROLE)) {
                    return interaction.reply({
                        content: 'You need the Customer role to leave a vouch.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const sale = getEligibleSale(
                    saleId,
                    interaction.guildId,
                    interaction.user.id
                );

                if (!sale) {
                    return interaction.reply({
                        content: 'This purchase is not eligible for a review.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                if (database.getReviewBySale(saleId)) {
                    return interaction.reply({
                        content: 'You have already reviewed this purchase. 💗',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const reviewText = interaction.fields.getTextInputValue('review_text');

                let reviewId;

                try {
                    reviewId = database.createReview({
                        guildId: interaction.guildId,
                        saleId,
                        customerId: interaction.user.id,
                        customerTag: interaction.user.tag,
                        rating,
                        reviewText
                    });
                } catch (error) {
                    if (String(error.code || '').startsWith('SQLITE_CONSTRAINT')) {
                        return interaction.reply({
                            content: 'This purchase already has a vouch. 💗',
                            flags: MessageFlags.Ephemeral
                        });
                    }

                    throw error;
                }

                const reviewChannel = await client.channels.fetch(REVIEWS_CHANNEL);

                if (!reviewChannel || !reviewChannel.isTextBased()) {
                    return interaction.reply({
                        content: 'Your review was saved, but the reviews channel could not be found. Please contact staff.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const stars = '⭐'.repeat(rating);

                const embed = new EmbedBuilder()
                    .setColor(config.branding.color)
                    .setTitle('New Customer Vouch 💗')
                    .addFields(
                        {
                            name: 'Customer',
                            value: `<@${interaction.user.id}>`,
                            inline: true
                        },
                        {
                            name: 'Seller',
                            value: `<@${sale.seller_id}>`,
                            inline: true
                        },
                        {
                            name: 'Rating',
                            value: stars,
                            inline: false
                        },
                        {
                            name: 'Review',
                            value: reviewText,
                            inline: false
                        },
                        {
                            name: 'Purchase',
                            value: sale.product_name,
                            inline: false
                        }
                    )
                    .setFooter({ text: `Cure Leaks • Review #${reviewId}` })
                    .setTimestamp();

                await reviewChannel.send({ embeds: [embed] });

                return interaction.reply({
                    content: 'Your vouch has been posted! Thank you for supporting Cure Leaks. 💗',
                    flags: MessageFlags.Ephemeral
                });
            }
        } catch (error) {
            console.error('Review interaction error:', error);

            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: 'Something went wrong while processing your review. Please contact staff.',
                    flags: MessageFlags.Ephemeral
                }).catch(() => {});
            }
        }
    });
}

module.exports = {
    createReviewButton,
    giveCustomerRole,
    sendReviewPrompt,
    registerReviewInteractions
};
