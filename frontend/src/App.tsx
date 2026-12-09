import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Layout } from './components'
import { AuthProvider, CartProvider } from './state'
import Home from './pages/Home'
import Store from './pages/Store'
import Product from './pages/Product'
import Cart from './pages/Cart'
import Checkout from './pages/Checkout'
import { Orders, OrderPage } from './pages/Orders'
import { Login, Register } from './pages/Auth'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <Layout>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/store" element={<Store />} />
              <Route path="/p/:slug" element={<Product />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/checkout" element={<Checkout />} />
              <Route path="/orders" element={<Orders />} />
              <Route path="/orders/:id" element={<OrderPage />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="*" element={<div className="container empty"><h1>Page not found</h1><Link className="btn btn-primary" to="/">Go home</Link></div>} />
            </Routes>
          </Layout>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
