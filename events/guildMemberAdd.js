const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const path = require('path');

module.exports = {
    name: 'guildMemberAdd',

    async execute(member) {
        const config = require('../config.json');
        const welcomeChannel = member.guild.channels.cache.get(config.channels.welcome);

        if (!welcomeChannel) {
            console.error('Cure Leaks welcome channel was not found.');
            return;
        }

        const bannerPath = path.join(__dirname, '..', config.welcome.bannerPath);
        const banner = new AttachmentBuilder(bannerPath, { name: 'CURE.png' });

        const embed = new EmbedBuilder()
            .setColor('#FF1493')
            .setTitle('CURE LEAKS | WELCOME')
            .setDescription(
                `Welcome ${member}!\n\n` +
                `We're glad you're here. Make yourself at home and check out the server!\n\n` +
                `⚡ <#${config.channels.roles}> — Get your roles\n` +
                `⚡ <#${config.channels.store}> — Browse the store\n` +
                `⚡ <#${config.channels.ticketPanel}> — Open a ticket`
            )
            .setImage('attachment://CURE.png')
            .setFooter({ text: 'CURE LEAKS | ⚡' })
            .setTimestamp();

        await welcomeChannel.send({
            content: `Welcome to Cure Leaks, ${member}!`,
            embeds: [embed],
            files: [banner]
        });
    }
};
