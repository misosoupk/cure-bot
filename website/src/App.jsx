
import { useEffect, useMemo, useState } from 'react'
import './App.css'

const API_URL = 'http://localhost:5000'

const categories = ['All Products', 'Digital Products']

function App() {
  const [activeCategory, setActiveCategory] = useState('All Products')
  const [search, setSearch] = useState('')
  const [user, setUser] = useState(null)
  const [checkingLogin, setCheckingLogin] = useState(true)
  const [loggingOut, setLoggingOut] = useState(false)
  const [showAccount, setShowAccount] = useState(false)

  const [products, setProducts] = useState([])
  const [loadingProducts, setLoadingProducts] = useState(true)
  const [productsError, setProductsError] = useState('')

  // Check Discord login
  useEffect(() => {
    async function checkLogin() {
      try {
        const response = await fetch(`${API_URL}/api/me`, {
          credentials: 'include',
        })

        const data = await response.json()

        if (data.loggedIn) setUser(data.user)
      } catch (error) {
        console.error('Could not check Discord login:', error)
      } finally {
        setCheckingLogin(false)
      }
    }

    checkLogin()
  }, [])

  // Load real products from the bot database
  useEffect(() => {
    async function loadProducts() {
      try {
        setLoadingProducts(true)
        setProductsError('')

        const response = await fetch(`${API_URL}/api/products`, {
          cache: 'no-store',
        })

        if (!response.ok) {
          throw new Error('Could not retrieve marketplace products.')
        }

        const data = await response.json()

        if (!data.success || !Array.isArray(data.products)) {
          throw new Error('The product response was invalid.')
        }

        const realProducts = data.products.map((product) => ({
          id: product.id,
          name: product.name,
          description: product.description || 'No description provided.',
          price: Number(product.priceCents || 0) / 100,
          seller: product.sellerTag || 'Cure Leaks Seller',
          stock: Number(product.stockQuantity || 0),
          availability: product.availability,
          media: product.media || [],
          category: 'Digital Products',
          tag:
            product.stockQuantity > 0 && product.availability === 'available'
              ? 'Available'
              : 'Unavailable',
          icon: '💎',
        }))

        setProducts(realProducts)
      } catch (error) {
        console.error('Could not load products:', error)
        setProductsError('We could not load the marketplace. Please try again.')
      } finally {
        setLoadingProducts(false)
      }
    }

    loadProducts()
  }, [])

  // Logout
  const handleLogout = async () => {
    setLoggingOut(true)

    try {
      const response = await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      })

      if (!response.ok) throw new Error('Logout failed')

      setUser(null)
      setShowAccount(false)
    } catch (error) {
      console.error('Logout error:', error)
      alert('Could not log out. Please try again.')
    } finally {
      setLoggingOut(false)
    }
  }

  // Search and category filtering
  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const matchesCategory =
        activeCategory === 'All Products' ||
        product.category === activeCategory

      const searchTerm = search.toLowerCase()

      const matchesSearch =
        product.name.toLowerCase().includes(searchTerm) ||
        product.category.toLowerCase().includes(searchTerm) ||
        product.description.toLowerCase().includes(searchTerm) ||
        product.seller.toLowerCase().includes(searchTerm)

      return matchesCategory && matchesSearch
    })
  }, [products, activeCategory, search])

  const avatarUrl = user?.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=256`
    : null

  return (
    <div className="app">
      <header className="site-header">
        <div className="nav-container">
          <a
            className="brand"
            href="#home"
            onClick={() => setShowAccount(false)}
          >
            <img src="/cure-logo.webp" alt="Cure Leaks Logo" />
            <span>CURE LEAKS</span>
          </a>

          <nav className="main-nav">
            <a href="#home" onClick={() => setShowAccount(false)}>Home</a>
            <a href="#marketplace" onClick={() => setShowAccount(false)}>Marketplace</a>
            <a href="#about" onClick={() => setShowAccount(false)}>About</a>

            {!checkingLogin && (
              user ? (
                <div className="account-area">
                  {avatarUrl && (
                    <img
                      className="account-avatar"
                      src={avatarUrl}
                      alt="Discord avatar"
                    />
                  )}

                  <button
                    className="account-button"
                    onClick={() => setShowAccount(!showAccount)}
                  >
                    {showAccount ? 'Back to Store' : 'My Account'}
                  </button>
                </div>
              ) : (
                <a
                  href={`${API_URL}/auth/discord`}
                  className="discord-login-button"
                >
                  Login with Discord
                </a>
              )
            )}
          </nav>
        </div>
      </header>

      {showAccount && user ? (
        <main className="account-page">
          <div className="account-heading">
            <p className="eyebrow">CURE LEAKS CUSTOMER AREA</p>
            <h1>My Account</h1>
            <p>Your account is connected to your Discord profile.</p>
          </div>

          <section className="profile-card">
            <div className="profile-top">
              {avatarUrl ? (
                <img
                  className="profile-avatar"
                  src={avatarUrl}
                  alt="Your Discord avatar"
                />
              ) : (
                <div className="profile-avatar profile-avatar-placeholder">
                  {user.username?.charAt(0)?.toUpperCase() || '?'}
                </div>
              )}

              <div>
                <h2>{user.globalName || user.username}</h2>
                <p>@{user.username}</p>
                <span className="connected-label">● Discord Connected</span>
              </div>
            </div>

            <div className="profile-details">
              <div>
                <span>Discord Username</span>
                <strong>{user.username}</strong>
              </div>

              <div>
                <span>Display Name</span>
                <strong>{user.globalName || user.username}</strong>
              </div>

              <div>
                <span>Discord Account ID</span>
                <strong className="account-id">{user.id}</strong>
              </div>
            </div>

            <button
              className="account-button logout-profile-button"
              onClick={handleLogout}
              disabled={loggingOut}
            >
              {loggingOut ? 'Logging out...' : 'Logout of Account'}
            </button>
          </section>

          <div className="account-feature-grid">
            <article className="account-feature-card">
              <span className="account-feature-icon">📦</span>
              <h3>My Orders</h3>
              <p>Your purchases and order tracking will appear here.</p>
              <span className="coming-label">Coming Soon</span>
            </article>

            <article className="account-feature-card">
              <span className="account-feature-icon">💎</span>
              <h3>Loyalty Rewards</h3>
              <p>Your points, rewards, and membership tier will appear here.</p>
              <span className="coming-label">Coming Soon</span>
            </article>

            <article className="account-feature-card">
              <span className="account-feature-icon">👑</span>
              <h3>VIP Membership</h3>
              <p>Your VIP subscription and membership status will appear here.</p>
              <span className="coming-label">Coming Soon</span>
            </article>
          </div>
        </main>
      ) : (
        <main>
          <section className="hero" id="home">
            <div className="hero-content">
              <p className="eyebrow">WELCOME TO CURE LEAKS</p>
              <h1>YOUR NEXT<span> LEVEL STARTS HERE.</span></h1>

              <p className="hero-description">
                Discover premium digital products, custom services, graphics,
                gaming resources, and exclusive memberships.
              </p>

              <div className="hero-actions">
                <a href="#marketplace" className="primary-button">
                  Explore Marketplace
                </a>
                <a href="#about" className="secondary-button">
                  Learn More
                </a>
              </div>
            </div>

            <div className="hero-logo">
              <img src="/cure-logo.webp" alt="Cure Leaks" />
            </div>
          </section>

          <section className="marketplace-section" id="marketplace">
            <div className="section-heading">
              <p className="eyebrow">THE CURE LEAKS STORE</p>
              <h2>Explore the Marketplace</h2>
              <p>Find the products and services you need, all in one place.</p>
            </div>

            <div className="marketplace-search">
              <input
                type="search"
                placeholder="Search products..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            <div className="category-list">
              {categories.map((category) => (
                <button
                  key={category}
                  className={
                    activeCategory === category
                      ? 'category-button active'
                      : 'category-button'
                  }
                  onClick={() => setActiveCategory(category)}
                >
                  {category}
                </button>
              ))}
            </div>

            <div className="products-grid">
              {loadingProducts ? (
                <div className="no-products">
                  <h3>Loading marketplace...</h3>
                  <p>Fetching the latest products from Cure Leaks.</p>
                </div>
              ) : productsError ? (
                <div className="no-products">
                  <h3>Marketplace unavailable</h3>
                  <p>{productsError}</p>
                  <button
                    className="category-button"
                    onClick={() => window.location.reload()}
                  >
                    Try Again
                  </button>
                </div>
              ) : filteredProducts.length > 0 ? (
                filteredProducts.map((product) => (
                  <article className="product-card" key={product.id}>
                    <div className="product-image">
                      <span className="product-icon">{product.icon}</span>
                      <span className="product-tag">{product.tag}</span>
                    </div>

                    <div className="product-info">
                      <span className="product-category">
                        {product.category}
                      </span>

                      <h3>{product.name}</h3>

                      <p className="product-description">
                        {product.description}
                      </p>

                      <div className="product-seller">
                        Seller: <strong>{product.seller}</strong>
                      </div>

                      <div className="product-bottom">
                        <div className="product-price">
                          <strong>${product.price.toFixed(2)}</strong>
                          <span className="product-stock">
                            {product.stock > 0 &&
                            product.availability === 'available'
                              ? `${product.stock} in stock`
                              : 'Out of stock'}
                          </span>
                        </div>

                        <button className="coming-soon-button" disabled>
                          Coming Soon
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              ) : (
                <div className="no-products">
                  <h3>No products found</h3>
                  <p>Try another search or choose a different category.</p>

                  <button
                    className="category-button"
                    onClick={() => {
                      setSearch('')
                      setActiveCategory('All Products')
                    }}
                  >
                    Clear Filters
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="about-section" id="about">
            <div className="about-content">
              <p className="eyebrow">ABOUT US</p>
              <h2>Welcome to Cure Leaks.</h2>

              <p>
                Cure Leaks is your destination for digital products, custom
                services, gaming resources, graphics, and more. Our goal is to
                bring quality products and a great experience together in one
                marketplace.
              </p>

              <a href="#marketplace" className="primary-button">
                Browse the Store
              </a>
            </div>
          </section>
        </main>
      )}

      <footer className="site-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <img src="/cure-logo.webp" alt="Cure Leaks Logo" />
            <span>CURE LEAKS</span>
          </div>

          <p>© {new Date().getFullYear()} Cure Leaks. All rights reserved.</p>

          <a href="#home" onClick={() => setShowAccount(false)}>
            Back to top ↑
          </a>
        </div>
      </footer>
    </div>
  )
}

export default App
