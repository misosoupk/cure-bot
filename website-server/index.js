
require('dotenv').config()

const express = require('express')
const cors = require('cors')
const session = require('express-session')
const crypto = require('crypto')
const Database = require('better-sqlite3')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 5000

// Existing Cure Leaks Discord server
const GUILD_ID = '1444863302965657773'

// Connect to the existing Discord bot database.
// READ-ONLY: the website cannot modify the bot's database.
const DATABASE_PATH = path.join(
  __dirname,
  '..',
  'persistent-data',
  'cureleaks.sqlite'
)

const db = new Database(DATABASE_PATH, {
  readonly: true,
  fileMustExist: true,
})

db.pragma('query_only = ON')

console.log('Connected to Cure Leaks database in read-only mode.')

app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true,
}))

app.use(express.json())

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: false,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}))

const CLIENT_ID = process.env.DISCORD_CLIENT_ID
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET
const CALLBACK_URL = process.env.DISCORD_CALLBACK_URL

// ==========================================
// HOME
// ==========================================

app.get('/', (req, res) => {
  res.send('Cure Leaks website backend is running!')
})

// ==========================================
// DISCORD LOGIN
// ==========================================

app.get('/auth/discord', (req, res) => {
  const state = crypto.randomBytes(32).toString('hex')
  req.session.oauthState = state

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: CALLBACK_URL,
    response_type: 'code',
    scope: 'identify',
    state,
  })

  res.redirect(
    `https://discord.com/oauth2/authorize?${params.toString()}`
  )
})

app.get('/auth/discord/callback', async (req, res) => {
  try {
    const { code, state } = req.query

    if (!code || !state || state !== req.session.oauthState) {
      return res.status(400).send('Invalid Discord login request.')
    }

    delete req.session.oauthState

    const tokenResponse = await fetch(
      'https://discord.com/api/oauth2/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          grant_type: 'authorization_code',
          code,
          redirect_uri: CALLBACK_URL,
        }),
      }
    )

    const tokenData = await tokenResponse.json()

    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error('Discord token error:', tokenData)
      return res.status(400).send('Discord authentication failed.')
    }

    const userResponse = await fetch(
      'https://discord.com/api/users/@me',
      {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
        },
      }
    )

    const user = await userResponse.json()

    if (!userResponse.ok) {
      console.error('Discord user error:', user)
      return res.status(400).send('Could not retrieve Discord account.')
    }

    req.session.user = {
      id: user.id,
      username: user.username,
      globalName: user.global_name,
      avatar: user.avatar,
    }

    req.session.save((error) => {
      if (error) {
        console.error('Session save error:', error)
        return res.status(500).send('Could not save login session.')
      }

      res.redirect('http://localhost:5173/')
    })
  } catch (error) {
    console.error('Discord login error:', error)
    res.status(500).send('Something went wrong during Discord login.')
  }
})

// ==========================================
// CURRENT CUSTOMER
// ==========================================

app.get('/api/me', (req, res) => {
  res.json({
    loggedIn: Boolean(req.session.user),
    user: req.session.user || null,
  })
})

// ==========================================
// MARKETPLACE PRODUCTS
// ==========================================

app.get('/api/products', (req, res) => {
  try {
    const products = db.prepare(`
      SELECT
        id,
        seller_id,
        seller_tag,
        name,
        description,
        price_cents,
        availability,
        media_json,
        stock_quantity,
        created_at,
        updated_at
      FROM products
      WHERE guild_id = ?
      ORDER BY id DESC
    `).all(GUILD_ID)

    const formattedProducts = products.map(product => {
      let media = []

      try {
        media = JSON.parse(product.media_json || '[]')
      } catch {
        media = []
      }

      return {
        id: product.id,
        sellerId: product.seller_id,
        sellerTag: product.seller_tag,
        name: product.name,
        description: product.description,
        priceCents: product.price_cents,
        availability: product.availability,
        media,
        stockQuantity: product.stock_quantity,
        createdAt: product.created_at,
        updatedAt: product.updated_at,
      }
    })

    res.json({
      success: true,
      products: formattedProducts,
    })
  } catch (error) {
    console.error('Products error:', error)
    res.status(500).json({ error: 'Could not load products.' })
  }
})

// ==========================================
// CUSTOMER ORDER HISTORY
// ==========================================

app.get('/api/orders', (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({
      error: 'Please log in with Discord first.',
    })
  }

  try {
    const orders = db.prepare(`
      SELECT
        id,
        seller_id,
        seller_tag,
        product_name,
        amount_cents,
        commission_cents,
        seller_earnings_cents,
        payment_method,
        status,
        created_at,
        completed_at
      FROM sales
      WHERE guild_id = ?
        AND buyer_id = ?
      ORDER BY id DESC
    `).all(GUILD_ID, req.session.user.id)

    res.set('Cache-Control', 'no-store')

    res.json({
      success: true,
      orders,
    })
  } catch (error) {
    console.error('Order history error:', error)
    res.status(500).json({ error: 'Could not load order history.' })
  }
})

// ==========================================
// CUSTOMER VIP MEMBERSHIP
// ==========================================

app.get('/api/vip', (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({
      error: 'Please log in with Discord first.',
    })
  }

  try {
    const membership = db.prepare(`
      SELECT
        user_id,
        user_tag,
        started_at,
        expires_at,
        status,
        created_at
      FROM vip_subscriptions
      WHERE guild_id = ?
        AND user_id = ?
    `).get(GUILD_ID, req.session.user.id)

    res.set('Cache-Control', 'no-store')

    res.json({
      success: true,
      membership: membership || null,
    })
  } catch (error) {
    console.error('VIP lookup error:', error)
    res.status(500).json({ error: 'Could not load VIP membership.' })
  }
})

// ==========================================
// LOGOUT
// ==========================================

app.post('/auth/logout', (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      return res.status(500).json({ error: 'Logout failed.' })
    }

    res.clearCookie('connect.sid')
    res.json({ success: true })
  })
})

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {
  console.log(`Cure Leaks backend running at http://localhost:${PORT}`)
})
