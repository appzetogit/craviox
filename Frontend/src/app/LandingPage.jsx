import { useEffect, useState } from "react"
import { Link } from "react-router-dom"

/**
 * craviox.com home. Ordering happens only in the Craviox app; the website tells
 * the Craviox story, points to the app, and links partners to their panels.
 *
 * Store links, contact email and phone come from Admin → App status (user app),
 * read through the public /api/v1/app-status/user endpoint.
 */

const ORANGE = "#F25A1A"

const JOURNEY = [
  {
    step: "Where it started",
    title: "A craving, and a city full of great kitchens",
    text: "Craviox began with a simple idea: the best food in town is often made by local restaurants that deserve to reach more people, quickly and reliably.",
  },
  {
    step: "What we built",
    title: "One app for customers, restaurants and riders",
    text: "Customers order in a few taps, restaurants manage their menu and orders from the Craviox partner app and panel, and our delivery partners bring it to your door.",
  },
  {
    step: "Where we're going",
    title: "Growing city by city, partner by partner",
    text: "We keep adding restaurants and delivery zones, and keep making every order faster and fairer for everyone involved.",
  },
]

const STEPS = [
  { n: "1", title: "Download the app", text: "Get the Craviox app on your phone." },
  { n: "2", title: "Pick your food", text: "Browse local restaurants near you and order in a few taps." },
  { n: "3", title: "Track it live", text: "Follow your order from the kitchen to your door." },
]

function StoreButton({ href, store }) {
  const label = store === "android" ? "Google Play" : "App Store"
  const small = store === "android" ? "Get it on" : "Download on the"
  const body = (
    <>
      <span className="text-[10px] uppercase tracking-wide opacity-80">{href ? small : "Coming soon on"}</span>
      <span className="text-base font-semibold leading-tight">{label}</span>
    </>
  )
  const cls = "flex min-w-[150px] flex-col items-start rounded-xl px-4 py-2 text-white"
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={`${cls} bg-gray-900 hover:bg-black`}>
      {body}
    </a>
  ) : (
    <span className={`${cls} cursor-default bg-gray-500`} aria-disabled="true">
      {body}
    </span>
  )
}

export default function LandingPage() {
  const [info, setInfo] = useState({ androidUrl: "", iosUrl: "", email: "", phone: "" })

  useEffect(() => {
    document.title = "Craviox — Food from local restaurants, delivered"
    let cancelled = false
    fetch("/api/v1/app-status/user")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const d = json?.data
        if (cancelled || !d) return
        setInfo({
          androidUrl: d.update?.androidUrl || d.update?.storeUrl || "",
          iosUrl: d.update?.iosUrl || "",
          email: d.contactEmail || "",
          phone: d.contactPhone || "",
        })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const stores = (
    <div className="flex flex-wrap gap-3">
      <StoreButton store="android" href={info.androidUrl} />
      <StoreButton store="ios" href={info.iosUrl} />
    </div>
  )

  return (
    <div className="min-h-screen bg-white text-gray-900" style={{ fontFamily: "Outfit, Inter, system-ui, sans-serif" }}>
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-gray-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <a href="#top" className="flex items-center gap-2">
            <img src="/craviox-logo.png" alt="" className="h-9 w-9" />
            <span className="text-xl font-extrabold tracking-tight">Craviox</span>
          </a>
          <nav className="hidden items-center gap-7 text-sm font-medium text-gray-600 md:flex">
            <a href="#journey" className="hover:text-gray-900">Our journey</a>
            <a href="#how" className="hover:text-gray-900">How it works</a>
            <a href="#partners" className="hover:text-gray-900">Partner with us</a>
            <a href="#contact" className="hover:text-gray-900">Contact</a>
          </nav>
          <a href="#download" className="rounded-full px-4 py-2 text-sm font-semibold text-white" style={{ background: ORANGE }}>
            Get the app
          </a>
        </div>
      </header>

      {/* Hero */}
      <section id="top" className="relative overflow-hidden">
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full opacity-10" style={{ background: ORANGE }} />
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-16 md:grid-cols-2 md:py-24">
          <div>
            <p className="mb-3 text-sm font-semibold uppercase tracking-widest" style={{ color: ORANGE }}>
              Happiness delivered
            </p>
            <h1 className="text-4xl font-extrabold leading-tight md:text-5xl">
              Food from your favourite local restaurants, delivered fast.
            </h1>
            <p className="mt-5 text-lg text-gray-600">
              Ordering on Craviox happens in our app. Download it to explore restaurants near you, order in a few taps and track your food live.
            </p>
            <div id="download" className="mt-8 scroll-mt-24">
              {stores}
            </div>
          </div>
          <div className="flex justify-center">
            <div className="flex h-72 w-72 items-center justify-center rounded-[3rem] shadow-2xl md:h-80 md:w-80" style={{ background: ORANGE }}>
              <img src="/craviox-logo.png" alt="Craviox" className="h-48 w-48 rounded-full bg-white p-4 md:h-56 md:w-56" />
            </div>
          </div>
        </div>
      </section>

      {/* Journey */}
      <section id="journey" className="scroll-mt-16 bg-gray-50 py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-3xl font-extrabold md:text-4xl">The Craviox journey</h2>
          <p className="mt-3 max-w-2xl text-gray-600">How a love for local food turned into a delivery platform built for customers, restaurants and riders.</p>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {JOURNEY.map((j, i) => (
              <li key={j.step} className="rounded-2xl border border-gray-200 bg-white p-6">
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: ORANGE }}>
                  {i + 1}
                </div>
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: ORANGE }}>{j.step}</p>
                <h3 className="mt-1 text-lg font-bold">{j.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-600">{j.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-16 py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-3xl font-extrabold md:text-4xl">How it works</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n} className="flex gap-4">
                <span className="text-4xl font-extrabold" style={{ color: ORANGE }}>{s.n}</span>
                <div>
                  <h3 className="text-lg font-bold">{s.title}</h3>
                  <p className="mt-1 text-sm text-gray-600">{s.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Partners */}
      <section id="partners" className="scroll-mt-16 bg-gray-900 py-16 text-white md:py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-3xl font-extrabold md:text-4xl">Partner with Craviox</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10">
              <h3 className="text-xl font-bold">Restaurant partners</h3>
              <p className="mt-2 text-sm text-gray-300">List your restaurant, manage your menu and orders, and reach more customers.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link to="/food/restaurant/signup" className="rounded-full px-4 py-2 text-sm font-semibold text-white" style={{ background: ORANGE }}>
                  Register your restaurant
                </Link>
                <Link to="/food/restaurant/login" className="rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-white/30 hover:bg-white/10">
                  Restaurant login
                </Link>
              </div>
            </div>
            <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10">
              <h3 className="text-xl font-bold">Delivery partners</h3>
              <p className="mt-2 text-sm text-gray-300">Ride with Craviox, choose when you work and earn on every delivery.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link to="/food/delivery/login" className="rounded-full px-4 py-2 text-sm font-semibold text-white" style={{ background: ORANGE }}>
                  Join as a delivery partner
                </Link>
                <Link to="/careers" className="rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-white/30 hover:bg-white/10">
                  Careers
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Contact + footer */}
      <footer id="contact" className="scroll-mt-16 py-12">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2">
              <img src="/craviox-logo.png" alt="" className="h-8 w-8" />
              <span className="text-lg font-extrabold">Craviox</span>
            </div>
            <p className="mt-3 text-sm text-gray-600">Food from local restaurants, delivered.</p>
            <div className="mt-4">{stores}</div>
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-gray-500">Contact</h3>
            <ul className="mt-3 space-y-2 text-sm">
              {info.email && <li><a href={`mailto:${info.email}`} className="hover:underline">{info.email}</a></li>}
              {info.phone && <li><a href={`tel:${info.phone}`} className="hover:underline">{info.phone}</a></li>}
              <li><Link to="/support" className="hover:underline">Help &amp; support</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-gray-500">Legal</h3>
            <ul className="mt-3 space-y-2 text-sm">
              <li><Link to="/privacy" className="hover:underline">Privacy policy</Link></li>
              <li><Link to="/terms" className="hover:underline">Terms &amp; conditions</Link></li>
              <li><Link to="/food/user/profile/refund" className="hover:underline">Refund policy</Link></li>
            </ul>
          </div>
        </div>
        <p className="mx-auto mt-10 max-w-6xl px-5 text-xs text-gray-400">© {new Date().getFullYear()} Craviox. All rights reserved.</p>
      </footer>
    </div>
  )
}
