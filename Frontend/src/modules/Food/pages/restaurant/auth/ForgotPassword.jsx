import { useEffect, useState } from "react"
import { useNavigate, useLocation } from "react-router-dom"
import { motion, useReducedMotion } from "framer-motion"
import { Shield, Loader2, Eye, EyeOff, ArrowLeft } from "lucide-react"
import { Button } from "@food/components/ui/button"
import { Label } from "@food/components/ui/label"
import { restaurantAPI } from "@food/api"
import { useCompanyName } from "@food/hooks/useCompanyName"
import RestaurantPartnerHero from "@food/components/restaurant/auth/RestaurantPartnerHero"

const THEME = "#008078"
const RESEND_SECONDS = 60

const inputClass =
  "h-12 w-full rounded-xl border border-gray-200 bg-white px-4 text-base font-medium text-gray-900 shadow-sm outline-none placeholder:text-gray-400 focus:ring-2 focus:ring-[#008078]/30"

/**
 * Forgot / set password for restaurant partners. Step 1 sends a code to the
 * account's registered mobile; step 2 takes the code and the new password.
 * Also how an existing restaurant (OTP-only so far) creates its first password.
 */
export default function RestaurantForgotPassword() {
  const companyName = useCompanyName()
  const navigate = useNavigate()
  const location = useLocation()
  const prefersReducedMotion = useReducedMotion()
  const [step, setStep] = useState(1)
  const [identifier, setIdentifier] = useState(() => location.state?.identifier || "")
  const [otp, setOtp] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState("")
  const [resendIn, setResendIn] = useState(0)

  useEffect(() => {
    if (resendIn <= 0) return undefined
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])

  const errorMessage = (err, fallback) =>
    err?.response?.data?.message || err?.response?.data?.error || err?.message || fallback

  const requestCode = async (e) => {
    e?.preventDefault()
    if (!identifier.trim()) {
      setError("Enter your email or registered mobile number")
      return
    }
    setError("")
    setIsLoading(true)
    try {
      await restaurantAPI.forgotPasswordRequestOtp(identifier)
      setStep(2)
      setResendIn(RESEND_SECONDS)
    } catch (err) {
      setError(errorMessage(err, "Could not send the code. Please try again."))
    } finally {
      setIsLoading(false)
    }
  }

  const resetPassword = async (e) => {
    e.preventDefault()
    if (otp.length < 4) {
      setError("Enter the code sent to your registered mobile")
      return
    }
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters")
      return
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match")
      return
    }
    setError("")
    setIsLoading(true)
    try {
      await restaurantAPI.forgotPasswordReset(identifier, otp, newPassword)
      sessionStorage.setItem("restaurantLoginMode", "password")
      navigate("/food/restaurant/login", {
        replace: true,
        state: {
          mode: "password",
          identifier: identifier.trim(),
          message: "Password set. Sign in with your new password.",
        },
      })
    } catch (err) {
      setError(errorMessage(err, "Could not set the password. Please try again."))
    } finally {
      setIsLoading(false)
    }
  }

  const formMotion = prefersReducedMotion
    ? {}
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.35, ease: "easeOut" } }

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-white">
      <div className="hidden h-full lg:block lg:w-1/2">
        <RestaurantPartnerHero themeColor={THEME} />
      </div>

      <div className="flex h-full w-full flex-col bg-[#F0F2F5] lg:w-1/2">
        <div className="relative shrink-0 overflow-hidden px-6 py-5 lg:hidden" style={{ backgroundColor: "#141018" }}>
          <div className="relative flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ backgroundColor: `${THEME}20` }}>
              <Shield className="h-3.5 w-3.5" style={{ color: THEME }} aria-hidden="true" />
            </div>
            <div>
              <p className="text-[10px] font-medium text-white/50">Partner Portal</p>
              <p className="text-sm font-semibold text-white">{companyName}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center overflow-y-auto px-5 py-8 sm:px-10">
          <motion.div {...formMotion} className="my-auto w-full max-w-[380px]">
            <button
              type="button"
              onClick={() => (step === 2 ? (setStep(1), setError("")) : navigate("/food/restaurant/login"))}
              className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-800"
            >
              <ArrowLeft className="h-4 w-4" />
              {step === 2 ? "Change email or mobile" : "Back to sign in"}
            </button>

            <div className="mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-gray-900">
                {step === 1 ? "Set or reset password" : "Create your password"}
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                {step === 1
                  ? "We'll send a code to the mobile number registered with your restaurant."
                  : `If an account matches ${identifier.trim()}, a code has been sent to its registered mobile.`}
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.08)] sm:p-7">
              {error && (
                <div role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
                  {error}
                </div>
              )}

              {step === 1 ? (
                <form onSubmit={requestCode} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <Label htmlFor="reset-identifier" className="text-sm font-medium text-gray-700">
                      Email or mobile number
                    </Label>
                    <input
                      id="reset-identifier"
                      type="text"
                      autoComplete="username"
                      placeholder="you@restaurant.com"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className={inputClass}
                      style={{ caretColor: THEME }}
                      autoFocus
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={isLoading || !identifier.trim()}
                    variant="ghost"
                    className="h-12 w-full rounded-xl border-0 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: THEME }}
                  >
                    {isLoading ? <><Loader2 className="h-4 w-4 animate-spin" /> Sending code...</> : "Send code"}
                  </Button>
                </form>
              ) : (
                <form onSubmit={resetPassword} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <Label htmlFor="reset-otp" className="text-sm font-medium text-gray-700">
                      Code from SMS
                    </Label>
                    <input
                      id="reset-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="Enter code"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      className={`${inputClass} tracking-[0.3em]`}
                      style={{ caretColor: THEME }}
                      autoFocus
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={resendIn > 0 || isLoading}
                        onClick={requestCode}
                        className="text-xs font-semibold text-[#008078] hover:underline disabled:text-gray-400 disabled:no-underline"
                      >
                        {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reset-password" className="text-sm font-medium text-gray-700">
                      New password
                    </Label>
                    <div className="flex overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm focus-within:ring-2 focus-within:ring-[#008078]/30">
                      <input
                        id="reset-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="At least 8 characters"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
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
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reset-confirm" className="text-sm font-medium text-gray-700">
                      Confirm password
                    </Label>
                    <input
                      id="reset-confirm"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={inputClass}
                      style={{ caretColor: THEME }}
                    />
                  </div>

                  <Button
                    type="submit"
                    disabled={isLoading || otp.length < 4 || !newPassword || !confirmPassword}
                    variant="ghost"
                    className="h-12 w-full rounded-xl border-0 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: THEME }}
                  >
                    {isLoading ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</> : "Set password"}
                  </Button>
                </form>
              )}
            </div>

            <p className="mt-5 text-center text-xs text-gray-400">
              Setting a password signs this restaurant out on other devices.
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  )
}
