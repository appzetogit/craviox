import { useEffect, useRef, useState } from "react"
import { useNavigate, useLocation, Link } from "react-router-dom"
import { motion, useReducedMotion } from "framer-motion"
import { Shield, Loader2, Eye, EyeOff } from "lucide-react"
import { Button } from "@food/components/ui/button"
import { Label } from "@food/components/ui/label"
import { restaurantAPI } from "@food/api"
import {
  setAuthData as setRestaurantAuthData,
  setRestaurantPendingPhone,
} from "@food/utils/auth"
import { resolveDeviceFcmToken, registerWebPushForCurrentModule } from "@food/utils/firebaseMessaging"
import { useCompanyName } from "@food/hooks/useCompanyName"
import { loadBusinessSettings, getModuleLogoUrl } from "@food/utils/businessSettings"
import RestaurantPartnerHero from "@food/components/restaurant/auth/RestaurantPartnerHero"
import cravioxLogo from "@food/assets/craviox-logo.png"

const DEFAULT_COUNTRY_CODE = "+91"
const THEME = "#008078"

export default function RestaurantLogin() {
  const companyName = useCompanyName()
  const navigate = useNavigate()
  const prefersReducedMotion = useReducedMotion()
  const phoneInputRef = useRef(null)
  const [logoUrl, setLogoUrl] = useState(() => getModuleLogoUrl("restaurant") || cravioxLogo)
  const [formData, setFormData] = useState(() => {
    const saved = sessionStorage.getItem("restaurantLoginPhone")
    return {
      phone: saved || "",
      countryCode: DEFAULT_COUNTRY_CODE,
    }
  })
  const location = useLocation()
  const [error, setError] = useState("")
  const [isSending, setIsSending] = useState(false)
  const [keyboardInset, setKeyboardInset] = useState(0)
  // "otp" (mobile + SMS code) or "password" (email/mobile + password).
  const [mode, setMode] = useState(
    () => location.state?.mode || sessionStorage.getItem("restaurantLoginMode") || "otp"
  )
  const [identifier, setIdentifier] = useState(() => location.state?.identifier || "")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [passwordNotSet, setPasswordNotSet] = useState(false)
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const notice = location.state?.message || ""

  const switchMode = (next) => {
    setMode(next)
    sessionStorage.setItem("restaurantLoginMode", next)
    setError("")
    setPasswordNotSet(false)
  }

  const handlePasswordLogin = async (e) => {
    e?.preventDefault()
    if (!identifier.trim() || !password) {
      setError("Enter your email or mobile number and password")
      return
    }
    setError("")
    setPasswordNotSet(false)
    setIsLoggingIn(true)
    try {
      let fcmToken = null
      let platform = "web"
      try {
        const resolved = await resolveDeviceFcmToken("restaurant", { allowPrompt: true })
        fcmToken = resolved?.token || null
        platform = resolved?.platform || "web"
      } catch {
        // Log in even without push notifications.
      }

      const response = await restaurantAPI.passwordLogin(identifier, password, fcmToken, platform)
      const data = response?.data?.data || response?.data
      const accessToken = data?.accessToken
      const restaurant = data?.user ?? data?.restaurant
      if (!accessToken || !restaurant) {
        setError("Login failed. Please try again.")
        return
      }
      setRestaurantAuthData("restaurant", accessToken, restaurant, data?.refreshToken ?? null)
      window.dispatchEvent(new Event("restaurantAuthChanged"))
      sessionStorage.removeItem("restaurantAuthData")
      sessionStorage.removeItem("restaurantLoginPhone")
      registerWebPushForCurrentModule("/food/restaurant", { force: true }).catch(() => {})
      navigate("/food/restaurant", { replace: true })
    } catch (err) {
      const body = err?.response?.data || {}
      const message = body.message || body.error || err?.message || "Login failed"
      if (body.code === "PASSWORD_NOT_SET" || body.errorCode === "PASSWORD_NOT_SET" || /set your password/i.test(message)) {
        setPasswordNotSet(true)
        setError("No password is set for this account yet. Set one with a code sent to your registered mobile.")
        return
      }
      if (/pending approval/i.test(message)) {
        setRestaurantPendingPhone(identifier.trim())
        navigate("/food/restaurant/pending-verification", {
          replace: true,
          state: { phone: identifier.trim() },
        })
        return
      }
      setError(err?.response?.status === 401 ? "Incorrect email/mobile or password" : message)
    } finally {
      setIsLoggingIn(false)
    }
  }

  const goToSetPassword = () =>
    navigate("/food/restaurant/forgot-password", { state: { identifier: identifier.trim() } })

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        await loadBusinessSettings()
        const logo = getModuleLogoUrl("restaurant")
        if (logo) setLogoUrl(logo)
      } catch {
        // keep fallback
      }
    }
    fetchSettings()

    const handleSettingsUpdate = async () => {
      await loadBusinessSettings()
      const logo = getModuleLogoUrl("restaurant")
      if (logo) setLogoUrl(logo)
    }
    window.addEventListener("businessSettingsUpdated", handleSettingsUpdate)
    return () => window.removeEventListener("businessSettingsUpdated", handleSettingsUpdate)
  }, [])

  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return undefined

    const updateKeyboardInset = () => {
      const viewport = window.visualViewport
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      setKeyboardInset(inset > 0 ? inset : 0)
    }

    updateKeyboardInset()
    window.visualViewport.addEventListener("resize", updateKeyboardInset)
    window.visualViewport.addEventListener("scroll", updateKeyboardInset)

    return () => {
      window.visualViewport.removeEventListener("resize", updateKeyboardInset)
      window.visualViewport.removeEventListener("scroll", updateKeyboardInset)
    }
  }, [])

  const validatePhone = (phone) => {
    if (!phone || phone.trim() === "") return "Phone number required"
    const digitsOnly = phone.replace(/\D/g, "")
    if (digitsOnly.length !== 10) return "Must be 10 digits"
    if (!["6", "7", "8", "9"].includes(digitsOnly[0])) return "Invalid number"
    return ""
  }

  const handlePhoneChange = (e) => {
    const value = e.target.value.replace(/\D/g, "").slice(0, 10)
    setFormData((prev) => ({ ...prev, phone: value }))
    sessionStorage.setItem("restaurantLoginPhone", value)
    if (error) setError(validatePhone(value))
  }

  const handleSendOTP = async () => {
    const phoneError = validatePhone(formData.phone)
    if (phoneError) {
      setError(phoneError)
      return
    }

    const fullPhone = `${formData.countryCode} ${formData.phone}`.trim()

    try {
      setIsSending(true)
      await restaurantAPI.sendOTP(fullPhone, "login")
      sessionStorage.setItem(
        "restaurantAuthData",
        JSON.stringify({
          method: "phone",
          phone: fullPhone,
          isSignUp: false,
          module: "restaurant",
        })
      )
      navigate("/food/restaurant/otp")
    } catch (apiErr) {
      setError(apiErr?.response?.data?.message || "Failed to send OTP")
    } finally {
      setIsSending(false)
    }
  }

  const formMotion = prefersReducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 12 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.35, ease: "easeOut" },
      }

  const isValidPhone = !validatePhone(formData.phone)

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-white">
      <div className="hidden h-full lg:block lg:w-1/2">
        <RestaurantPartnerHero themeColor={THEME} />
      </div>

      <div className="flex h-full w-full flex-col bg-[#F0F2F5] lg:w-1/2">
        <div className="relative shrink-0 overflow-hidden px-6 py-5 lg:hidden" style={{ backgroundColor: "#141018" }}>
          <div
            className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full blur-2xl"
            style={{ backgroundColor: `${THEME}35` }}
          />
          <div className="relative flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ backgroundColor: `${THEME}20` }}
            >
              <Shield className="h-3.5 w-3.5" style={{ color: THEME }} aria-hidden="true" />
            </div>
            <div>
              <p className="text-[10px] font-medium text-white/50">Partner Portal</p>
              <p className="text-sm font-semibold text-white">{companyName}</p>
            </div>
          </div>
        </div>

        <div
          className="flex flex-1 items-center justify-center overflow-y-auto px-5 py-8 sm:px-10"
          style={{ paddingBottom: keyboardInset ? `${keyboardInset + 24}px` : undefined }}
        >
          <motion.div {...formMotion} className="my-auto w-full max-w-[380px]">
            <div className="mb-7 text-center lg:text-left">
              <div className="mb-5 flex justify-center lg:justify-start">
                <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-200">
                  <img
                    src={logoUrl}
                    alt={`${companyName} logo`}
                    className="h-full w-full scale-[1.65] object-contain"
                    loading="lazy"
                    onError={(e) => {
                      if (e.target.src !== cravioxLogo) e.target.src = cravioxLogo
                    }}
                  />
                </div>
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-gray-900">Partner sign in</h2>
              <p className="mt-1 text-sm text-gray-500">
                {mode === "password"
                  ? "Sign in with your email or mobile number and password"
                  : "Enter your registered mobile number to receive a secure OTP"}
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.08)] sm:p-7">
              <div role="tablist" aria-label="Sign-in method" className="mb-5 grid grid-cols-2 rounded-xl bg-gray-100 p-1">
                {[
                  { key: "otp", label: "Mobile OTP" },
                  { key: "password", label: "Email & password" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={mode === tab.key}
                    onClick={() => switchMode(tab.key)}
                    className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                      mode === tab.key ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {notice && !error && (
                <div role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                  {notice}
                </div>
              )}

              {mode === "password" ? (
                <form onSubmit={handlePasswordLogin} className="space-y-4" noValidate>
                  {error && (
                    <div role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
                      {error}
                      {passwordNotSet && (
                        <button
                          type="button"
                          onClick={goToSetPassword}
                          className="mt-2 block font-semibold underline"
                        >
                          Set password now
                        </button>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="restaurant-identifier" className="text-sm font-medium text-gray-700">
                      Email or mobile number
                    </Label>
                    <input
                      id="restaurant-identifier"
                      type="text"
                      autoComplete="username"
                      placeholder="you@restaurant.com"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="h-12 w-full rounded-xl border border-gray-200 bg-white px-4 text-base font-medium text-gray-900 shadow-sm outline-none placeholder:text-gray-400 focus:ring-2 focus:ring-[#008078]/30"
                      style={{ caretColor: THEME }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="restaurant-password" className="text-sm font-medium text-gray-700">
                      Password
                    </Label>
                    <div className="flex overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm focus-within:ring-2 focus-within:ring-[#008078]/30">
                      <input
                        id="restaurant-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="h-12 w-full border-0 bg-transparent px-4 text-base font-medium text-gray-900 outline-none placeholder:text-gray-400"
                        style={{ caretColor: THEME }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="px-3 text-gray-400 hover:text-gray-600"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={goToSetPassword}
                        className="text-xs font-semibold text-[#008078] hover:underline"
                      >
                        Forgot or set password?
                      </button>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={isLoggingIn || !identifier.trim() || !password}
                    variant="ghost"
                    className="h-12 w-full cursor-pointer rounded-xl border-0 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: THEME }}
                  >
                    {isLoggingIn ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Signing in...
                      </>
                    ) : (
                      "Sign in"
                    )}
                  </Button>
                </form>
              ) : (
              <div className="space-y-4">
                {error && (
                  <div role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
                    {error}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="restaurant-phone" className="text-sm font-medium text-gray-700">
                    Mobile number
                  </Label>
                  <div className="flex overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition-all focus-within:ring-2 focus-within:ring-[#008078]/30">
                    <div className="flex items-center border-r border-gray-200 bg-gray-50 px-4 text-sm font-semibold text-gray-700">
                      +91
                    </div>
                    <input
                      ref={phoneInputRef}
                      id="restaurant-phone"
                      type="tel"
                      maxLength={10}
                      inputMode="numeric"
                      autoComplete="tel-national"
                      placeholder="00000 00000"
                      value={formData.phone}
                      onChange={handlePhoneChange}
                      className="h-12 w-full border-0 bg-transparent px-4 text-base font-medium text-gray-900 outline-none placeholder:text-gray-400"
                      style={{ caretColor: THEME }}
                    />
                  </div>
                </div>

                <Button
                  onClick={handleSendOTP}
                  disabled={!isValidPhone || isSending}
                  variant="ghost"
                  className="h-12 w-full cursor-pointer rounded-xl border-0 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: THEME }}
                >
                  {isSending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending OTP...
                    </>
                  ) : (
                    "Continue securely"
                  )}
                </Button>
              </div>
              )}
            </div>

            <footer className="mt-5 space-y-2 text-center">
              <p className="text-xs text-gray-400">
                Secure partner login &middot; {companyName}
              </p>
              <p className="text-[11px] text-gray-400">
                <Link to="/food/restaurant/terms" className="transition-colors hover:text-[#008078]">
                  Terms
                </Link>
                {" · "}
                <Link to="/food/restaurant/privacy" className="transition-colors hover:text-[#008078]">
                  Privacy
                </Link>
                {" · "}
                <Link to="/food/restaurant/help-content" className="transition-colors hover:text-[#008078]">
                  Support
                </Link>
              </p>
            </footer>
          </motion.div>
        </div>
      </div>
    </div>
  )
}
