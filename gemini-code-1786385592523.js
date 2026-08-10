const http = require('http');
const fs = require('fs');
const path = require('path');
require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  AuditLogEvent,
  PermissionFlagsBits,
  ChannelType,
} = require('discord.js');

const DB_PATH = path.join(__dirname, 'database.json');

function loadDatabase() {
  try {
    if (!fs.existsSync(DB_PATH)) {
      const defaultData = {
        logChannelId: process.env.LOG_CHANNEL_ID || null,
        whitelist: process.env.WHITELIST_USERS ? process.env.WHITELIST_USERS.split(',').map(s => s.trim()) : [],
        antiLink: true,
        antiBot: true,
      };
      fs.writeFileSync(DB_PATH, JSON.stringify(defaultData, null, 2));
      return defaultData;
    }
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[DB LOAD ERROR]:', err.message);
    return { logChannelId: null, whitelist: [], antiLink: true, antiBot: true };
  }
}

const DB = loadDatabase();

function saveDatabase() {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(DB, null, 2));
  } catch (err) {
    console.error('[DB SAVE ERROR]:', err.message);
  }
}

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Security Bot 7/24 Aktif!');
}).listen(PORT, () => console.log(`[SYSTEM] Health Check Portu (${PORT}) Aktif.`));

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildAuditLogs,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
});

const CONFIG = {
  TOKEN: process.env.DISCORD_TOKEN,
  CLIENT_ID: process.env.CLIENT_ID,
  PREFIX: (process.env.PREFIX || 'o!').toLowerCase(),
};

const messageLog = new Map();

process.on('unhandledRejection', (err) => console.error('[GUARD REJECTION]:', err?.message || err));
process.on('uncaughtException', (err) => console.error('[GUARD EXCEPTION]:', err?.message || err));

async function sendLog(guild, embed) {
  if (!DB.logChannelId || !guild) return;
  try {
    const channel = guild.channels.cache.get(DB.logChannelId);
    if (channel && channel.isTextBased()) {
      await channel.send({ embeds: [embed] }).catch(() => {});
    }
  } catch (err) {
    console.error('[LOG ERROR]:', err.message);
  }
}

function isWhitelisted(userId) {
  return DB.whitelist.includes(userId) || userId === client.user.id;
}

async function registerSlashCommands() {
  if (!CONFIG.TOKEN || !CONFIG.CLIENT_ID) return;

  const slashCommands = [
    new SlashCommandBuilder()
      .setName('log')
      .setDescription('Güvenlik ve denetim log kanalını ayarlar veya gösterir.')
      .addChannelOption(opt =>
        opt
          .setName('kanal')
          .setDescription('Logların gönderileceği metin kanalı')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
      .setName('whitelist')
      .setDescription('Güvenli kullanıcı listesini (Whitelist) yönetir.')
      .addSubcommand(sub =>
        sub
          .setName('ekle')
          .setDescription('Whitelist listesine bir kullanıcı ekler.')
          .addUserOption(opt => opt.setName('kullanici').setDescription('Eklenecek kullanıcı').setRequired(true))
      )
      .addSubcommand(sub =>
        sub
          .setName('cikar')
          .setDescription('Whitelist listesinden bir kullanıcıyı çıkarır.')
          .addUserOption(opt => opt.setName('kullanici').setDescription('Çıkarılacak kullanıcı').setRequired(true))
      )
      .addSubcommand(sub =>
        sub
          .setName('liste')
          .setDescription('Whitelist listesindeki tüm kullanıcıları gösterir.')
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
      .setName('clear')
      .setDescription('Kanalda belirtilen miktarda mesajı siler.')
      .addIntegerOption(opt => opt.setName('sayi').setDescription('Silinecek mesaj sayısı (1-100)').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    new SlashCommandBuilder()
      .setName('yardim')
      .setDescription('Bot yardım ve sistem durum menüsünü gösterir.'),

    new SlashCommandBuilder()
      .setName('ping')
      .setDescription('Botun anlık gecikme süresini gösterir.')
  ];

  const rest = new REST({ version: '10' }).setToken(CONFIG.TOKEN);
  try {
    console.log('[SLASH] Slash komutları Discord API ile senkronize ediliyor...');
    await rest.put(Routes.applicationCommands(CONFIG.CLIENT_ID), { body: slashCommands.map(c => c.toJSON()) });
    console.log('[SLASH] Slash komutları başarıyla aktif edildi!');
  } catch (err) {
    console.error('[SLASH HATA]:', err.message);
  }
}

client.once('ready', async () => {
  console.log(`[ONLINE] ${client.user.tag} aktif! Whitelisted: ${DB.whitelist.length} kişi.`);
  await registerSlashCommands();
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const { commandName, options, guild } = interaction;

  if (['log', 'whitelist'].includes(commandName) && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return interaction.reply({ content: '❌ Bu komutu kullanmak için `Yönetici` yetkisine sahip olmalısınız.', ephemeral: true });
  }

  if (commandName === 'log') {
    const targetChannel = options.getChannel('kanal');

    if (targetChannel) {
      DB.logChannelId = targetChannel.id;
      saveDatabase();

      const embed = new EmbedBuilder()
        .setTitle('⚙️ Log Kanalı Güncellendi')
        .setDescription(`Güvenlik ve denetim logları artık ${targetChannel} kanalına gönderilecek.`)
        .setColor(0x00FF00)
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return sendLog(guild, embed);
    } else {
      const currentCh = DB.logChannelId ? `<#${DB.logChannelId}>` : '`Henüz Ayarlanmadı`';
      return interaction.reply({
        content: `📋 Mevcut Log Kanalı: ${currentCh}\nDeğiştirmek için: \`/log kanal: #kanal-adi\``,
        ephemeral: true,
      });
    }
  }

  if (commandName === 'whitelist') {
    const sub = options.getSubcommand();

    if (sub === 'ekle') {
      const targetUser = options.getUser('kullanici');
      if (!DB.whitelist.includes(targetUser.id)) {
        DB.whitelist.push(targetUser.id);
        saveDatabase();
      }

      const embed = new EmbedBuilder()
        .setTitle('✅ Whitelist Eklendi')
        .setDescription(`${targetUser} (\`${targetUser.id}\`) güvenli listeye eklendi.`)
        .setColor(0x00FF00);

      await interaction.reply({ embeds: [embed] });
      return sendLog(guild, embed);
    }

    if (sub === 'cikar') {
      const targetUser = options.getUser('kullanici');
      DB.whitelist = DB.whitelist.filter(id => id !== targetUser.id);
      saveDatabase();

      const embed = new EmbedBuilder()
        .setTitle('❌ Whitelist Çıkarıldı')
        .setDescription(`${targetUser} (\`${targetUser.id}\`) güvenli listeden çıkarıldı.`)
        .setColor(0xFF0000);

      await interaction.reply({ embeds: [embed] });
      return sendLog(guild, embed);
    }

    if (sub === 'liste') {
      const members = DB.whitelist.map(id => `<@${id}> (\`${id}\`)`).join('\n') || 'Listede kimse yok.';
      const embed = new EmbedBuilder()
        .setTitle('🛡️ Whitelist Listesi')
        .setDescription(members)
        .setColor(0x5865F2);

      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  }

  if (commandName === 'clear') {
    const amount = options.getInteger('sayi');
    if (amount < 1 || amount > 100) return interaction.reply({ content: 'Lütfen 1 ile 100 arasında bir sayı girin.', ephemeral: true });

    await interaction.channel.bulkDelete(amount, true).catch(() => {});
    return interaction.reply({ content: `🧹 \`${amount}\` adet mesaj temizlendi.`, ephemeral: true });
  }

  if (commandName === 'yardim') {
    const embed = new EmbedBuilder()
      .setTitle('🛡️ Security Guard Pro - Sistem Paneli')
      .setDescription('Aktif koruma modülleri ve komutlar:')
      .addFields(
        { name: '📜 /log [kanal]', value: 'Log kanalını ayarlar veya gösterir.' },
        { name: '🛡️ /whitelist [ekle|cikar|liste]', value: 'Güvenli kullanıcı listesini yönetir.' },
        { name: '🧹 /clear [sayı]', value: 'Toplu mesaj siler.' },
        { name: '⚡ /ping', value: 'Botun gecikme süresini ölçer.' },
        { name: '🔒 Aktif Koruma Modülleri', value: '`Kanal Guard`, `Rol Guard`, `Anti-Bot`, `Anti-Ban`, `Anti-Spam`, `Anti-Link`' }
      )
      .setColor(0x5865F2);
    return interaction.reply({ embeds: [embed] });
  }

  if (commandName === 'ping') {
    return interaction.reply(`🏓 Pong! Gecikme: \`${client.ws.ping}ms\``);
  }
});

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;

  const isUserWhitelisted = isWhitelisted(message.author.id);

  if (!isUserWhitelisted && DB.antiLink) {
    const linkRegex = /(https?:\/\/[^\s]+)|(discord\.gg\/[^\s]+)/gi;
    if (linkRegex.test(message.content)) {
      if (message.deletable) await message.delete().catch(() => {});
      return message.channel.send(`⚠️ ${message.author}, bu sunucuda reklam veya link paylaşımı yasaktır!`).then(m => setTimeout(() => m.delete().catch(() => {}), 5000));
    }
  }

  if (!isUserWhitelisted) {
    const now = Date.now();
    const userData = messageLog.get(message.author.id) || { count: 0, lastMessageTime: now };

    if (now - userData.lastMessageTime < 5000) {
      userData.count += 1;
      if (userData.count >= 5) {
        if (message.deletable) await message.delete().catch(() => {});
        if (message.member?.moderatable) await message.member.timeout(10 * 60 * 1000, 'Anti-Spam Koruması').catch(() => {});
        messageLog.delete(message.author.id);
        return;
      }
    } else {
      userData.count = 1;
      userData.lastMessageTime = now;
    }
    messageLog.set(message.author.id, userData);
  }

  const contentLower = message.content.toLowerCase();
  if (!contentLower.startsWith(CONFIG.PREFIX)) return;

  const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
  const command = args.shift()?.toLowerCase();

  if (command === 'log') {
    if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return message.reply('❌ Yetkiniz yetersiz.');
    const channel = message.mentions.channels.first();
    if (channel) {
      DB.logChannelId = channel.id;
      saveDatabase();
      return message.reply(`✅ Log kanalı ${channel} olarak ayarlandı ve kaydedildi.`);
    }
    return message.reply(`📋 Mevcut log kanalı: ${DB.logChannelId ? `<#${DB.logChannelId}>` : 'Ayarlanmadı'}`);
  }

  if (command === 'whitelist' || command === 'wl') {
    if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return message.reply('❌ Yetkiniz yetersiz.');
    const sub = args[0]?.toLowerCase();
    const target = message.mentions.users.first();

    if (sub === 'ekle' && target) {
      if (!DB.whitelist.includes(target.id)) {
        DB.whitelist.push(target.id);
        saveDatabase();
      }
      return message.reply(`✅ **${target.tag}** güvenli listeye eklendi.`);
    }
    if (sub === 'cikar' && target) {
      DB.whitelist = DB.whitelist.filter(id => id !== target.id);
      saveDatabase();
      return message.reply(`❌ **${target.tag}** güvenli listeden çıkarıldı.`);
    }
    if (sub === 'liste') {
      const members = DB.whitelist.map(id => `<@${id}>`).join(', ') || 'Liste boş.';
      return message.reply(`🛡️ **Whitelist:** ${members}`);
    }
    return message.reply(`Kullanım: \`${CONFIG.PREFIX}whitelist [ekle|cikar|liste] @kullanici\``);
  }

  if (command === 'clear' || command === 'sil') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return message.reply('❌ Yetkiniz yetersiz.');
    const count = parseInt(args[0]);
    if (!count || count < 1 || count > 100) return message.reply('Lütfen 1-100 arası bir miktar belirtin.');
    await message.channel.bulkDelete(count + 1, true).catch(() => {});
  }
});

client.on('channelDelete', async (channel) => {
  if (!channel.guild) return;
  const me = channel.guild.members.me;
  if (!me || !me.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

  try {
    await new Promise(r => setTimeout(r, 1000));
    const logs = await channel.guild.fetchAuditLogs({ limit: 1, type: AuditLogEvent.ChannelDelete }).catch(() => null);
    if (!logs) return;
    const entry = logs.entries.first();
    if (!entry) return;

    const { executor } = entry;
    if (!executor || isWhitelisted(executor.id)) return;

    const member = await channel.guild.members.fetch(executor.id).catch(() => null);
    if (member && member.bannable) await member.ban({ reason: 'İzinsiz Kanal Silme Guard' }).catch(() => {});

    const newCh = await channel.guild.channels.create({
      name: channel.name,
      type: channel.type,
      parent: channel.parentId || undefined,
      reason: 'Guard Otomatik Kurtarma',
    }).catch(() => null);

    if (newCh) {
      sendLog(channel.guild, new EmbedBuilder()
        .setTitle('🚨 Kanal Koruması Tetiklendi')
        .setDescription(`**${executor.tag}** yetkilisi \`${channel.name}\` kanalını sildiği için banlandı. Kanal kurtarıldı: ${newCh}`)
        .setColor(0xFF0000)
        .setTimestamp()
      );
    }
  } catch (err) {
    console.error('[CHANNEL GUARD ERROR]:', err.message);
  }
});

client.on('roleDelete', async (role) => {
  if (!role.guild) return;
  const me = role.guild.members.me;
  if (!me || !me.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

  try {
    await new Promise(r => setTimeout(r, 1000));
    const logs = await role.guild.fetchAuditLogs({ limit: 1, type: AuditLogEvent.RoleDelete }).catch(() => null);
    if (!logs) return;
    const entry = logs.entries.first();
    if (!entry) return;

    const { executor } = entry;
    if (!executor || isWhitelisted(executor.id)) return;

    const member = await role.guild.members.fetch(executor.id).catch(() => null);
    if (member && member.bannable) await member.ban({ reason: 'İzinsiz Rol Silme Guard' }).catch(() => {});

    const newRole = await role.guild.roles.create({
      name: role.name,
      color: role.color,
      hoist: role.hoist,
      permissions: role.permissions,
      mentionable: role.mentionable,
      reason: 'Guard Otomatik Kurtarma',
    }).catch(() => null);

    if (newRole) {
      sendLog(role.guild, new EmbedBuilder()
        .setTitle('🚨 Rol Koruması Tetiklendi')
        .setDescription(`**${executor.tag}** yetkilisi \`${role.name}\` rolünü sildiği için banlandı. Rol kurtarıldı: ${newRole}`)
        .setColor(0xFF0000)
        .setTimestamp()
      );
    }
  } catch (err) {
    console.error('[ROLE GUARD ERROR]:', err.message);
  }
});

client.on('guildMemberAdd', async (member) => {
  if (!member.user.bot) return;

  try {
    await new Promise(r => setTimeout(r, 1000));
    const logs = await member.guild.fetchAuditLogs({ limit: 1, type: AuditLogEvent.BotAdd }).catch(() => null);
    if (!logs) return;
    const entry = logs.entries.first();
    if (!entry) return;

    const { executor } = entry;
    if (!executor || isWhitelisted(executor.id)) return;

    if (member.bannable) await member.ban({ reason: 'İzinsiz Bot Ekleme Guard' }).catch(() => {});
    const inviter = await member.guild.members.fetch(executor.id).catch(() => null);
    if (inviter && inviter.bannable) await inviter.ban({ reason: 'İzinsiz Bot Sokma Guard' }).catch(() => {});

    sendLog(member.guild, new EmbedBuilder()
      .setTitle('🚨 Anti-Bot Koruması Tetiklendi')
      .setDescription(`**${executor.tag}** yetkilisi izinsiz olarak **${member.user.tag}** botunu ekledi. Bot ve yetkili banlandı.`)
      .setColor(0xFF0000)
      .setTimestamp()
    );
  } catch (err) {
    console.error('[ANTI-BOT ERROR]:', err.message);
  }
});

client.on('guildBanAdd', async (ban) => {
  const me = ban.guild.members.me;
  if (!me || !me.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

  try {
    await new Promise(r => setTimeout(r, 1000));
    const logs = await ban.guild.fetchAuditLogs({ limit: 1, type: AuditLogEvent.MemberBanAdd }).catch(() => null);
    if (!logs) return;
    const entry = logs.entries.first();
    if (!entry) return;

    const { executor } = entry;
    if (!executor || isWhitelisted(executor.id)) return;

    const executorMember = await ban.guild.members.fetch(executor.id).catch(() => null);
    if (executorMember && executorMember.bannable) await executorMember.ban({ reason: 'İzinsiz Ban Atma Guard' }).catch(() => {});

    await ban.guild.bans.remove(ban.user.id, 'Guard Sağ-Tık Ban İptali').catch(() => {});

    sendLog(ban.guild, new EmbedBuilder()
      .setTitle('🚨 Anti-Ban Koruması Tetiklendi')
      .setDescription(`**${executor.tag}** yetkilisi izinsiz olarak **${ban.user.tag}** kullanıcısını banladı. Yetkili banlandı, kullanıcının banı kaldırıldı.`)
      .setColor(0xFF0000)
      .setTimestamp()
    );
  } catch (err) {
    console.error('[ANTI-BAN ERROR]:', err.message);
  }
});

client.login(CONFIG.TOKEN).catch(err => console.error('[FATAL LOGIN ERROR]:', err.message));