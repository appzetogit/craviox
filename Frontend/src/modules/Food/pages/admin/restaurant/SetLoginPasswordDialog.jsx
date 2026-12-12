import { useState } from "react"
import { KeyRound, Loader2, Eye, EyeOff, Copy, Check } from "lucide-react"
import { adminAPI } from "@food/api"

const generatePassword = () => {
  // No look-alike characters (0/O, 1/l/I) so it can be read out over the phone.
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  const bytes = new Uint32Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join("")
}

/**
 * Admin → Restaurants: set the restaurant's login password for the
 * "Email & password" sign-in on the partner login page.
 */
export default function SetLoginPasswordDialog({ restaurant, onClose }) {
  const [password, setPassword] = useState("")
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState(null)
  const [copied, setCopied] = useState(false)

  const id = restaurant?._id || restaurant?.id
  const name = restaurant?.name || restaurant?.restaurantName || "Restaurant"

  const save = async (e) => {
    e.preventDefault()
    if (password.length < 8) {
      setError("Password must be at least 8 characters")
      return
    }
    setError("")
    setSaving(true)
    try {
      const res = await adminAPI.setRestaurantLoginPassword(id, password)
      setResult(res?.data?.data || {})
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || "Could not set the password")
    } finally {
      setSaving(false)
    }
  }

  const loginWith = [result?.email, result?.phone].filter(Boolean).join(" or ")
  const copyText = `Login: ${typeof window !== "undefined" ? window.location.origin : ""}/food/restaurant/login\n${
    loginWith ? `Email/mobile: ${loginWith}\n` : ""
  }Password: ${password}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked: the details are on screen to copy by hand.
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={saving ? undefined : onClose}>
      <div className="w-full max-w-md rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="p-6">
          <div className="mb-4 flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50">
              <KeyRound className="h-6 w-6 text-teal-700" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Set login password</h3>
              <p className="text-sm text-slate-600">{name}</p>
            </div>
          </div>

          {result ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                Password set. The restaurant has been signed out on all devices.
              </div>
              <div className="space-y-1 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <p>
                  <span className="font-medium">Sign in with:</span>{" "}
                  {loginWith || "the restaurant's registered email or mobile"}
                </p>
                <p className="break-all">
                  <span className="font-medium">Password:</span> <span className="font-mono">{password}</span>
                </p>
                {!result.email && (
                  <p className="pt-1 text-xs text-amber-700">
                    No owner email on file, so they sign in with the mobile number. Add an email under Edit details to allow email sign-in.
                  </p>
                )}
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={copy}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? "Copied" : "Copy details"}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={save} className="space-y-4" noValidate>
              <p className="text-sm text-slate-600">
                The restaurant can then sign in on the partner login page under <b>Email &amp; password</b>, using its
                registered email or mobile number. Mobile OTP login keeps working.
              </p>

              {error && (
                <div role="alert" className="rounded-lg border border-red-100 bg-red-50 px-4 py-2.5 text-sm text-red-600">
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="admin-restaurant-password" className="text-sm font-medium text-slate-700">
                    New password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setPassword(generatePassword())
                      setShow(true)
                    }}
                    className="text-xs font-semibold text-teal-700 hover:underline"
                  >
                    Generate
                  </button>
                </div>
                <div className="flex overflow-hidden rounded-lg border border-slate-300 focus-within:ring-2 focus-within:ring-teal-600/30">
                  <input
                    id="admin-restaurant-password"
                    type={show ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 w-full border-0 px-3 text-sm outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? "Hide password" : "Show password"}
                    className="px-3 text-slate-400 hover:text-slate-600"
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-xs text-slate-500">This signs the restaurant out on all its devices.</p>
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving}
                  className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || password.length < 8}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {saving ? "Saving..." : "Set password"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
