
const {
    EmbedBuilder,
    SlashCommandBuilder,
    MessageFlags
} = require('discord.js');

const database = require('../database/database');

const OWNER = '1582594473802596423';
const MANAGEMENT = '1582594515074813952';
const SELLER = '1582638932703715408';

const paymentManagers = [OWNER, MANAGEMENT];
const sellerRole = SELLER;

const paymentChoices = [
    { name: 'Cash App', value: 'Cash App' },
    { name: 'PayPal', value: 'PayPal' },
    { name: 'Venmo', value: 'Venmo' },
    { name: 'Zelle', value: 'Zelle' },
    { name: 'Other', value: 'Other' }
];

const paymentCommands = [
    new SlashCommandBuilder()
        .setName('seller')
        .setDescription('Publicly view a seller’s payment information.')
        .addUserOption(option =>
            option.setName('member')
                .setDescription('Choose a seller.')
                .setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName('addpayment')
        .setDescription('Add or update a seller payment method.')
        .addStringOption(option =>
            option.setName('method')
                .setDescription('Payment method.')
                .setRequired(true)
                .addChoices(...paymentChoices)
        )
        .addStringOption(option =>
            option.setName('details')
                .setDescription('Your payment tag, username, or link.')
                .setRequired(true)
        )
        .addUserOption(option =>
            option.setName('member')
                .setDescription('Seller to update (management only).')
                .setRequired(false)
        ),

    new SlashCommandBuilder()
        .setName('removepayment')
        .setDescription('Remove a seller payment method.')
        .addUserOption(option =>
            option.setName('member')
                .setDescription('Seller whose method you are removing.')
                .setRequired(true)
        )
        .addStringOption(option =>
            option.setName('method')
                .setDescription('Payment method to remove.')
                .setRequired(true)
                .addChoices(...paymentChoices)
        )
];

function hasRole(interaction, roles) {
    return roles.some(role =>
        interaction.member.roles.cache.has(role)
    );
}

async function handlePaymentCommand(interaction) {
    const command = interaction.commandName;

    if (!['seller', 'addpayment', 'removepayment'].includes(command)) {
        return false;
    }

    const guild = interaction.guild;

    if (command === 'seller') {
        const selectedUser = interaction.options.getUser('member');
        const member = await guild.members.fetch(selectedUser.id).catch(() => null);

        if (!member || !member.roles.cache.has(sellerRole)) {
            await interaction.reply({
                content: 'That member does not have the Seller role.',
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const methods = database.getSellerPayments(guild.id, selectedUser.id);

        if (!methods.length) {
            await interaction.reply({
                content: `No payment information has been saved for ${selectedUser.tag}.`
            });
            return true;
        }

        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setTitle('⚡ CURE LEAKS | SELLER PAYMENT INFO')
            .setDescription(`Payment information for **${selectedUser.tag}**`)
            .addFields(methods.map(item => ({
                name: item.method,
                value: `\`${item.details.replace(/`/g, "'")}\``,
                inline: false
            })))
            .setFooter({ text: 'CURE LEAKS ⚡ • Payment information.' })
            .setTimestamp();

        await interaction.reply({
            embeds: [embed]
        });

        return true;
    }

    if (command === 'addpayment') {
        const selectedUser = interaction.options.getUser('member');
        const method = interaction.options.getString('method');
        const details = interaction.options.getString('details').trim();

        if (!details || details.length > 500) {
            await interaction.reply({
                content: 'Payment details must be between 1 and 500 characters.',
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        let targetId = interaction.user.id;
        let targetTag = interaction.user.tag;

        if (selectedUser) {
            if (!hasRole(interaction, paymentManagers)) {
                await interaction.reply({
                    content: 'Only Owner and Management can add payment details for another seller.',
                    flags: MessageFlags.Ephemeral
                });
                return true;
            }

            targetId = selectedUser.id;
            targetTag = selectedUser.tag;
        } else if (
            !interaction.member.roles.cache.has(sellerRole) &&
            !hasRole(interaction, paymentManagers)
        ) {
            await interaction.reply({
                content: 'Only Sellers, Owner, and Management can add payment information.',
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const targetMember = await guild.members.fetch(targetId).catch(() => null);

        if (!targetMember || !targetMember.roles.cache.has(sellerRole)) {
            await interaction.reply({
                content: 'That member must have the Seller role before payment information can be saved.',
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        database.saveSellerPayment({
            guildId: guild.id,
            sellerId: targetId,
            sellerTag: targetTag,
            method,
            details
        });

        await interaction.reply({
            content: `Successfully saved **${method}** payment information for **${targetTag}**.`,
            flags: MessageFlags.Ephemeral
        });

        return true;
    }

    if (command === 'removepayment') {
        if (!hasRole(interaction, paymentManagers)) {
            await interaction.reply({
                content: 'Only Owner and Management can remove seller payment information.',
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const selectedUser = interaction.options.getUser('member');
        const method = interaction.options.getString('method');

        const removed = database.removeSellerPayment(
            guild.id,
            selectedUser.id,
            method
        );

        await interaction.reply({
            content: removed
                ? `Removed **${method}** payment information for **${selectedUser.tag}**.`
                : `No **${method}** payment information was found for **${selectedUser.tag}**.`,
            flags: MessageFlags.Ephemeral
        });

        return true;
    }

    return false;
}

module.exports = {
    paymentCommands,
    handlePaymentCommand
};
