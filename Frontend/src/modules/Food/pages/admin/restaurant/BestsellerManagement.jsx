import { useCallback, useEffect, useState } from "react"
import { Loader2, RefreshCw, Search } from "lucide-react"
import { Card } from "@food/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@food/components/ui/dialog"
import { adminAPI } from "@food/api"
import { toast } from "sonner"

const TAG_LABEL = {
  bestseller: "Bestseller",
  trending: "Trending",
  top_rated: "Top rated",
  recommended: "Recommended",
}
const TAG_STYLE = {
  bestseller: "bg-orange-100 text-orange-700",
  trending: "bg-purple-100 text-purple-700",
  top_rated: "bg-green-100 text-green-700",
  recommended: "bg-blue-100 text-blue-700",
}
const RESTAURANT_TAGS = ["bestseller", "trending", "top_rated", "recommended"]
const DISH_TAGS = ["bestseller", "trending", "top_rated", "recommended"]

const unwrap = (res) => res?.data?.data ?? res?.data ?? null
const errText = (e) => e?.response?.data?.message || e?.message || "Something went wrong"
const fmtDate = (d) => (d ? new Date(d).toLocaleString() : "—")

function TagChip({ tag, manual }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TAG_STYLE[tag] || "bg-slate-100 text-slate-700"}`}>
      {TAG_LABEL[tag] || tag}
      {manual && <span title="Admin override">•</span>}
    </span>
  )
}

function Stats({ row }) {
  const s = row.auto?.bestseller?.stats
  if (!s) return <span className="text-xs text-slate-400">No orders in the window</span>
  return (
    <div className="text-xs text-slate-600 space-y-0.5">
      <div>
        {s.ordersShort} orders (short) · {s.ordersLong} (long) · prev {s.ordersPrev}
      </div>
      <div>
        Completion {s.completion}% · Cancel/refund {s.cancellation}% · Repeat {s.repeat}% · Growth {s.growthPct}%
      </div>
      {row.rangeSales && (
        <div className="text-slate-800">
          Selected dates: {row.rangeSales.delivered} delivered · {row.rangeSales.cancelled} cancelled · ₹
          {Math.round(row.rangeSales.revenue)}
        </div>
      )}
    </div>
  )
}

function OverrideDialog({ target, onClose, onSaved }) {
  const [tag, setTag] = useState("bestseller")
  const [active, setActive] = useState(true)
  const [expiresAt, setExpiresAt] = useState("")
  const [reason, setReason] = useState("")
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setTag("bestseller")
    setActive(true)
    setExpiresAt("")
    setReason("")
  }, [target])
  if (!target) return null
  const tags = target.entityType === "restaurant" ? RESTAURANT_TAGS : DISH_TAGS
  const overrides = Object.entries(target.row.overrides || {})

  const save = async () => {
    setSaving(true)
    try {
      await adminAPI.setTagOverride({
        entityType: target.entityType,
        entityId: target.row.id,
        tag,
        active,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        reason,
      })
      toast.success("Override saved")
      onSaved()
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setSaving(false)
    }
  }
  const remove = async (t) => {
    try {
      await adminAPI.removeTagOverride({ entityType: target.entityType, entityId: target.row.id, tag: t })
      toast.success("Back to automatic")
      onSaved()
    } catch (e) {
      toast.error(errText(e))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Override tags: {target.row.name}</DialogTitle>
          <DialogDescription>
            An override beats the automatic result until it expires or you remove it.
            {target.entityType === "dish" && " Recommended on a dish is the restaurant's own pick and is set directly."}
          </DialogDescription>
        </DialogHeader>

        {overrides.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Current overrides</p>
            {overrides.map(([t, o]) => (
              <div key={t} className="flex items-center justify-between rounded border px-3 py-2 text-sm">
                <div>
                  <TagChip tag={t} /> {o.active ? "forced on" : "forced off"}
                  <div className="text-xs text-slate-500">Expires: {o.expiresAt ? fmtDate(o.expiresAt) : "never"}</div>
                </div>
                <button className="text-xs text-red-600 hover:underline" onClick={() => remove(t)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-3">
          <label className="block text-sm">
            Tag
            <select className="mt-1 w-full rounded border px-2 py-1.5" value={tag} onChange={(e) => setTag(e.target.value)}>
              {tags.map((t) => (
                <option key={t} value={t}>
                  {TAG_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={active} onChange={() => setActive(true)} /> Show tag
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={!active} onChange={() => setActive(false)} /> Hide tag
            </label>
          </div>
          {!(target.entityType === "dish" && tag === "recommended") && (
            <label className="block text-sm">
              Expires (optional)
              <input
                type="datetime-local"
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </label>
          )}
          <label className="block text-sm">
            Reason (optional)
            <input
              className="mt-1 w-full rounded border px-2 py-1.5"
              value={reason}
              maxLength={300}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </div>
        <DialogFooter>
          <button className="rounded border px-4 py-2 text-sm" onClick={onClose}>
            Close
          </button>
          <button
            className="rounded bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            disabled={saving}
            onClick={save}
          >
            {saving ? "Saving…" : "Save override"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EntityTable({ entityType, zones, categories, onOpenDishes, restaurantFilter, clearRestaurantFilter }) {
  const [filters, setFilters] = useState({ search: "", zoneId: "", city: "", tag: "", categoryId: "", from: "", to: "" })
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ items: [], total: 0, limit: 25 })
  const [loading, setLoading] = useState(false)
  const [target, setTarget] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit: 25 }
      for (const [k, v] of Object.entries(filters)) if (v) params[k] = v
      if (params.to) params.to = new Date(new Date(params.to).getTime() + 86400000).toISOString().slice(0, 10)
      if (restaurantFilter) params.restaurantId = restaurantFilter.id
      const res = entityType === "restaurant" ? await adminAPI.getTagRestaurants(params) : await adminAPI.getTagDishes(params)
      setData(unwrap(res) || { items: [], total: 0, limit: 25 })
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setLoading(false)
    }
  }, [entityType, filters, page, restaurantFilter])

  useEffect(() => {
    load()
  }, [load])

  const set = (k) => (e) => {
    setPage(1)
    setFilters((f) => ({ ...f, [k]: e.target.value }))
  }
  const pages = Math.max(1, Math.ceil((data.total || 0) / (data.limit || 25)))

  return (
    <Card className="p-4">
      <div className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <div className="relative">
          <Search className="absolute left-2 top-2 h-4 w-4 text-slate-400" />
          <input
            className="rounded border py-1.5 pl-8 pr-2"
            placeholder={entityType === "restaurant" ? "Restaurant name" : "Dish name"}
            value={filters.search}
            onChange={set("search")}
          />
        </div>
        <select className="rounded border px-2 py-1.5" value={filters.zoneId} onChange={set("zoneId")}>
          <option value="">All zones</option>
          {zones.map((z) => (
            <option key={z.id || z._id} value={z.id || z._id}>
              {z.name || z.zoneName}
            </option>
          ))}
        </select>
        <input className="w-28 rounded border px-2 py-1.5" placeholder="City" value={filters.city} onChange={set("city")} />
        <select className="rounded border px-2 py-1.5" value={filters.tag} onChange={set("tag")}>
          <option value="">Any tag</option>
          {(entityType === "restaurant" ? RESTAURANT_TAGS : DISH_TAGS).map((t) => (
            <option key={t} value={t}>
              {TAG_LABEL[t]}
            </option>
          ))}
        </select>
        {entityType === "dish" && (
          <select className="rounded border px-2 py-1.5" value={filters.categoryId} onChange={set("categoryId")}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id || c._id} value={c.id || c._id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-1">
          From <input type="date" className="rounded border px-2 py-1" value={filters.from} onChange={set("from")} />
        </label>
        <label className="flex items-center gap-1">
          To <input type="date" className="rounded border px-2 py-1" value={filters.to} onChange={set("to")} />
        </label>
        {restaurantFilter && (
          <span className="rounded-full bg-slate-100 px-3 py-1">
            {restaurantFilter.name}{" "}
            <button className="ml-1 text-slate-500" onClick={clearRestaurantFilter}>
              ✕
            </button>
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </div>
      ) : data.items.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">Nothing matches these filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">{entityType === "restaurant" ? "Restaurant" : "Dish"}</th>
                <th className="py-2 pr-3">Tags now</th>
                <th className="py-2 pr-3">Bestseller rank / score</th>
                <th className="py-2 pr-3">Performance</th>
                <th className="py-2 pr-3">Rating</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => {
                const best = row.auto?.bestseller
                return (
                  <tr key={row.id} className="border-b align-top">
                    <td className="py-3 pr-3">
                      <div className="font-medium">{row.name}</div>
                      <div className="text-xs text-slate-500">
                        {entityType === "restaurant"
                          ? [row.zoneName, row.city].filter(Boolean).join(" · ")
                          : [row.restaurantName, row.categoryName].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {row.tags.length === 0 && <span className="text-xs text-slate-400">None</span>}
                        {row.tags.map((t) => (
                          <TagChip key={t} tag={t} manual={Boolean(row.overrides?.[t])} />
                        ))}
                      </div>
                    </td>
                    <td className="py-3 pr-3 max-w-xs">
                      {best ? (
                        <>
                          <div>
                            {best.rank ? `#${best.rank}` : "—"} · {best.score ?? "—"}
                          </div>
                          <div className="text-xs text-slate-500">{best.reason}</div>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <Stats row={row} />
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      {row.rating ? `${row.rating.toFixed(1)} (${row.totalRatings})` : "—"}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {entityType === "restaurant" && (
                        <button className="mr-3 text-xs text-slate-600 hover:underline" onClick={() => onOpenDishes(row)}>
                          Dishes
                        </button>
                      )}
                      <button
                        className="rounded border px-3 py-1 text-xs hover:bg-slate-50"
                        onClick={() => setTarget({ entityType, row })}
                      >
                        Override
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
        <span>{data.total} total</span>
        <div className="flex gap-2">
          <button disabled={page <= 1} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span className="py-1">
            {page} / {pages}
          </span>
          <button disabled={page >= pages} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      </div>

      <OverrideDialog
        target={target}
        onClose={() => setTarget(null)}
        onSaved={() => {
          setTarget(null)
          load()
        }}
      />
    </Card>
  )
}

const NUMBER_FIELDS = [
  ["shortWindowDays", "Short window (days)"],
  ["longWindowDays", "Long window (days)"],
  ["maxOrdersPerCustomer", "Max orders counted per customer"],
  ["restaurantMinOrders", "Restaurant: minimum orders"],
  ["restaurantTopN", "Restaurant: Bestsellers per zone"],
  ["dishMinOrders", "Dish: minimum orders"],
  ["dishTopN", "Dish: Bestsellers per restaurant"],
  ["trendingMinGrowthPct", "Trending: minimum growth %"],
  ["trendingMinRecentOrders", "Trending restaurant: minimum recent orders"],
  ["dishTrendingMinRecentOrders", "Trending dish: minimum recent orders"],
  ["topRatedMinRating", "Top rated: minimum rating"],
  ["topRatedMinReviews", "Top rated restaurant: minimum reviews"],
  ["dishTopRatedMinReviews", "Top rated dish: minimum reviews"],
]
const WEIGHT_LABEL = {
  orders7: "Orders, short window",
  orders30: "Orders, long window",
  rating: "Rating",
  repeat: "Repeat customers",
  completion: "Completion rate",
  cancellation: "Cancellation & refund rate (penalty)",
  growth: "Growth",
}

function SettingsTab() {
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)

  const load = useCallback(async () => {
    try {
      setForm(unwrap(await adminAPI.getTagSettings()))
    } catch (e) {
      toast.error(errText(e))
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (!form) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    )
  }

  const save = async () => {
    setSaving(true)
    try {
      const body = { autoEnabled: form.autoEnabled, timezone: form.timezone, weights: form.weights }
      for (const [k] of NUMBER_FIELDS) body[k] = Number(form[k])
      setForm(unwrap(await adminAPI.updateTagSettings(body)))
      toast.success("Settings saved. They apply from the next calculation.")
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setSaving(false)
    }
  }
  const recalc = async () => {
    setRunning(true)
    try {
      await adminAPI.recalculateTags()
      toast.success("Tags recalculated")
      load()
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setRunning(false)
    }
  }
  const summary = form.lastRunSummary

  return (
    <Card className="p-5 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={form.autoEnabled}
            onChange={(e) => setForm({ ...form, autoEnabled: e.target.checked })}
          />
          Automatic calculation on
        </label>
        <div className="text-xs text-slate-500">
          Last run: {fmtDate(form.lastRunAt)}
          {summary?.restaurants && (
            <>
              {" "}
              · {summary.restaurants.active} restaurant and {summary.dishes.active} dish tags active
            </>
          )}
        </div>
        <button
          className="inline-flex items-center gap-2 rounded border px-3 py-1.5 text-sm disabled:opacity-50"
          disabled={running}
          onClick={recalc}
        >
          <RefreshCw className={`h-4 w-4 ${running ? "animate-spin" : ""}`} /> Recalculate now
        </button>
      </div>

      <div>
        <p className="mb-2 text-sm font-semibold">Thresholds</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {NUMBER_FIELDS.map(([k, label]) => (
            <label key={k} className="block text-sm">
              {label}
              <input
                type="number"
                step={k === "topRatedMinRating" ? "0.1" : "1"}
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              />
            </label>
          ))}
          <label className="block text-sm">
            Timezone
            <input
              className="mt-1 w-full rounded border px-2 py-1.5"
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            />
          </label>
        </div>
      </div>

      <div>
        <p className="mb-1 text-sm font-semibold">Bestseller score weights (0–1)</p>
        <p className="mb-2 text-xs text-slate-500">
          Order counts are compared within the zone (restaurants) or within the restaurant (dishes).
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.keys(WEIGHT_LABEL).map((k) => (
            <label key={k} className="block text-sm">
              {WEIGHT_LABEL[k]}
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={form.weights?.[k] ?? 0}
                onChange={(e) => setForm({ ...form, weights: { ...form.weights, [k]: e.target.value } })}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          className="rounded bg-slate-900 px-5 py-2 text-sm text-white disabled:opacity-50"
          disabled={saving}
          onClick={save}
        >
          {saving ? "Saving…" : "Save settings"}
        </button>
      </div>
    </Card>
  )
}

const ACTION_LABEL = {
  granted: "Gained",
  revoked: "Lost",
  override_set: "Override set",
  override_removed: "Override removed",
  override_expired: "Override expired",
}

function HistoryTab() {
  const [filters, setFilters] = useState({ entityType: "", tag: "", source: "" })
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ items: [], total: 0, limit: 50 })
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const params = { page, limit: 50 }
    for (const [k, v] of Object.entries(filters)) if (v) params[k] = v
    adminAPI
      .getTagHistory(params)
      .then((res) => !cancelled && setData(unwrap(res) || { items: [], total: 0, limit: 50 }))
      .catch((e) => toast.error(errText(e)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [filters, page])

  const set = (k) => (e) => {
    setPage(1)
    setFilters((f) => ({ ...f, [k]: e.target.value }))
  }
  const pages = Math.max(1, Math.ceil((data.total || 0) / (data.limit || 50)))

  return (
    <Card className="p-4">
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <select className="rounded border px-2 py-1.5" value={filters.entityType} onChange={set("entityType")}>
          <option value="">Restaurants and dishes</option>
          <option value="restaurant">Restaurants</option>
          <option value="dish">Dishes</option>
        </select>
        <select className="rounded border px-2 py-1.5" value={filters.tag} onChange={set("tag")}>
          <option value="">Any tag</option>
          {RESTAURANT_TAGS.map((t) => (
            <option key={t} value={t}>
              {TAG_LABEL[t]}
            </option>
          ))}
        </select>
        <select className="rounded border px-2 py-1.5" value={filters.source} onChange={set("source")}>
          <option value="">Automatic and manual</option>
          <option value="auto">Automatic</option>
          <option value="manual">Admin</option>
          <option value="partner">Restaurant</option>
        </select>
      </div>
      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </div>
      ) : data.items.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">No changes yet.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-slate-500">
              <th className="py-2 pr-3">When</th>
              <th className="py-2 pr-3">Restaurant / dish</th>
              <th className="py-2 pr-3">Tag</th>
              <th className="py-2 pr-3">Change</th>
              <th className="py-2 pr-3">By</th>
              <th className="py-2">Reason</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((h) => (
              <tr key={h.id} className="border-b align-top">
                <td className="py-2 pr-3 whitespace-nowrap">{fmtDate(h.createdAt)}</td>
                <td className="py-2 pr-3">
                  {h.entityName || h.entityId}
                  <span className="ml-1 text-xs text-slate-400">{h.entityType}</span>
                </td>
                <td className="py-2 pr-3">
                  <TagChip tag={h.tag} />
                </td>
                <td className="py-2 pr-3">{ACTION_LABEL[h.action] || h.action}</td>
                <td className="py-2 pr-3">{h.source === "auto" ? "Automatic" : h.source === "partner" ? "Restaurant" : "Admin"}</td>
                <td className="py-2 text-xs text-slate-600">{h.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="mt-3 flex items-center justify-end gap-2 text-xs text-slate-500">
        <button disabled={page <= 1} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span>
          {page} / {pages}
        </span>
        <button disabled={page >= pages} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </Card>
  )
}

const TABS = [
  ["restaurants", "Restaurants"],
  ["dishes", "Dishes"],
  ["settings", "Settings"],
  ["history", "History"],
]

export default function BestsellerManagement() {
  const [tab, setTab] = useState("restaurants")
  const [zones, setZones] = useState([])
  const [categories, setCategories] = useState([])
  const [dishRestaurant, setDishRestaurant] = useState(null)

  useEffect(() => {
    adminAPI
      .getZones()
      .then((res) => setZones(res?.data?.data?.zones || res?.data?.data || []))
      .catch(() => {})
    adminAPI
      .getCategories({ limit: 1000 })
      .then((res) => setCategories(res?.data?.data?.categories || []))
      .catch(() => {})
  }, [])

  return (
    <div className="space-y-4 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-semibold">Bestseller management</h1>
        <p className="text-sm text-slate-500">
          Bestseller, Trending and Top rated are worked out every hour from completed orders. Restaurants are ranked
          within their zone, dishes within their restaurant. Overrides here take priority.
        </p>
      </div>
      <div className="flex gap-1 border-b">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            className={`px-4 py-2 text-sm ${tab === key ? "border-b-2 border-slate-900 font-medium" : "text-slate-500"}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "restaurants" && (
        <EntityTable
          entityType="restaurant"
          zones={zones}
          categories={categories}
          onOpenDishes={(row) => {
            setDishRestaurant({ id: row.id, name: row.name })
            setTab("dishes")
          }}
        />
      )}
      {tab === "dishes" && (
        <EntityTable
          entityType="dish"
          zones={zones}
          categories={categories}
          restaurantFilter={dishRestaurant}
          clearRestaurantFilter={() => setDishRestaurant(null)}
        />
      )}
      {tab === "settings" && <SettingsTab />}
      {tab === "history" && <HistoryTab />}
    </div>
  )
}
