/**
 * Logic behind the item page's "Add-on groups" editor.
 *
 * A JavaScript port of the restaurant app's addon_group_plan.dart, so the web
 * panel and the app save groups the same way. The backend has no group
 * entity: a group is every add-on of the restaurant sharing a `groupName`, so
 * renaming or re-ruling one touches all of them.
 */

/** API add-on (GET /food/restaurant/addons) -> the shape used here. */
export const toAddonModel = (json = {}) => {
  const num = (v, d) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : d
  }
  const group = json.group && typeof json.group === "object" ? json.group : {}
  return {
    id: String(json.id ?? json._id ?? ""),
    name: String(json.name ?? ""),
    foodType: String(json.foodType ?? "veg"),
    price: num(json.price, 0),
    approvalStatus: String(json.approvalStatus ?? "pending"),
    foodIds: Array.isArray(json.foodIds) ? json.foodIds.map(String) : [],
    groupName: String(group.name ?? ""),
    minSelect: Math.trunc(num(group.minSelect, 0)),
    maxSelect: Math.trunc(num(group.maxSelect, 1)),
    groupSortOrder: Math.trunc(num(group.sortOrder, 0)),
    sortOrder: Math.trunc(num(json.sortOrder, 0)),
    isDefault: json.isDefault === true,
  }
}

const lower = (s) => String(s || "").toLowerCase()
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Groups add-ons by group name: named groups first (by group order, then
 * name), "" (ungrouped) last; options sorted by sortOrder, then name.
 */
export const groupAddons = (addons) => {
  const map = new Map()
  for (const a of addons) {
    const key = a.groupName.trim()
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(a)
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || cmp(lower(a.name), lower(b.name)))
  }
  return [...map.entries()].sort(([ka, va], [kb, vb]) => {
    if ((ka === "") !== (kb === "")) return ka === "" ? 1 : -1
    return va[0].groupSortOrder - vb[0].groupSortOrder || cmp(lower(ka), lower(kb))
  })
}

let draftSeq = 0
const key = () => `d${++draftSeq}`

/** An option as edited. source null = to be created on save. */
export const draftOption = ({ source = null, name = "", price = 0, veg = true } = {}) => ({
  key: key(),
  source,
  name,
  price,
  veg,
})
export const draftOptionOf = (a) => draftOption({ source: a, name: a.name, price: a.price, veg: a.foodType === "veg" })
export const isWholeMenu = (o) => o.source != null && o.source.foodIds.length === 0

/** originalName: null = brand new group; "" = the ungrouped "Add-ons" card. */
export const draftGroup = ({ originalName = null, name = "", min = 0, max = 1, originalSortOrder = null, options = [] } = {}) => ({
  key: key(),
  originalName,
  name,
  min,
  max,
  originalMin: min,
  originalMax: max,
  originalSortOrder,
  options,
})

export const isUngrouped = (g) => g.originalName === ""
const isRenamed = (g) => g.originalName != null && g.name.trim() !== g.originalName
const rulesChanged = (g) => g.min !== g.originalMin || g.max !== g.originalMax

/**
 * An existing restaurant group, with this item's view of it. Rules come from
 * the lowest-groupSortOrder member, as the backend does.
 */
export const draftFromExisting = (name, all, shown) => {
  const members = all.filter((a) => a.groupName === name)
  const lead = members.reduce((a, b) => (b.groupSortOrder < a.groupSortOrder ? b : a))
  return draftGroup({
    originalName: name,
    name,
    min: name === "" ? 0 : lead.minSelect,
    max: name === "" ? 1 : lead.maxSelect,
    originalSortOrder: lead.groupSortOrder,
    options: shown.map(draftOptionOf),
  })
}

/** The groups currently offered on foodId ("" = item not created yet). */
export const buildDraftGroups = (all, foodId) => {
  const applying = all.filter((a) => a.foodIds.length === 0 || (foodId && a.foodIds.includes(foodId)))
  // groupAddons trims names; match on the stored value.
  return groupAddons(applying).map(([, list]) => draftFromExisting(list[0].groupName, all, list))
}

/**
 * First problem with what the user changed, or null. Untouched groups are not
 * validated so legacy data never blocks saving an item.
 */
export const validateGroups = (groups, all, foodId) => {
  const before = new Map(buildDraftGroups(all, foodId).map((g) => [g.originalName, g]))
  const names = new Set()
  const newOptionNames = new Set()
  for (const g of groups) {
    for (const o of g.options) {
      const changed = o.source == null || o.name !== o.source.name
      if (!changed) continue
      const n = o.name.trim().toLowerCase()
      if (!n) return "Every option needs a name."
      if (newOptionNames.has(n) || all.some((a) => a.id !== o.source?.id && a.name.trim().toLowerCase() === n)) {
        return `An add-on called "${o.name.trim()}" already exists.`
      }
      newOptionNames.add(n)
    }
    if (isUngrouped(g)) continue
    const name = g.name.trim()
    const k = name.toLowerCase()
    if (!name) return "Every add-on group needs a name."
    if (names.has(k)) return `Two groups are called "${name}".`
    names.add(k)

    const old = before.get(g.originalName)
    const untouched =
      old != null &&
      !isRenamed(g) &&
      !rulesChanged(g) &&
      g.options.map((o) => o.source?.id ?? "").join() === old.options.map((o) => o.source?.id ?? "").join()
    if (untouched) continue

    if (name.length > 120) return `Group name "${name}" is too long.`
    if (k === "add-ons") return '"Add-ons" is reserved. Pick another group name.'
    if (k !== String(g.originalName ?? "").trim().toLowerCase() && all.some((a) => a.groupName.trim().toLowerCase() === k)) {
      return `A group called "${name}" already exists. Use "Reuse existing group" or pick another name.`
    }
    if (g.options.length === 0) return `"${name}": add an option or delete the group.`
    if (g.min < 0 || g.max < 1 || g.max > 20 || g.min > g.max) return `"${name}": check the minimum and maximum choices.`
    if (g.min > g.options.length) return `"${name}": needs at least ${g.min} options.`
    if (g.originalName != null && rulesChanged(g) && g.min > 0) {
      const members = all.filter((a) => a.groupName === g.originalName)
      const others = new Set(members.flatMap((a) => a.foodIds))
      others.delete(foodId)
      for (const f of others) {
        const n = members.filter((a) => a.foodIds.length === 0 || a.foodIds.includes(f)).length
        if (n < g.min) return `"${name}" is shared with an item that has fewer than ${g.min} of its options.`
      }
    }
  }
  return null
}

/**
 * Keeps stored sort orders where they already produce the wanted sequence
 * (backend sorts by order, then name); bumps only the ones that do not.
 */
const orders = (wanted) => {
  const out = []
  wanted.forEach(([stored, name], i) => {
    let o = stored ?? (i === 0 ? 0 : out[i - 1] + 1)
    if (i > 0 && (o < out[i - 1] || (o === out[i - 1] && cmp(lower(name), lower(wanted[i - 1][1])) <= 0))) {
      o = out[i - 1] + 1
    }
    out.push(o > 999 ? 999 : o)
  })
  return out
}

/**
 * The creates and PATCHes that make the restaurant's add-ons match `groups`
 * for this item. A write: { id (null = create), label, foodIds?, group?,
 * sortOrder?, name?, price?, veg }. Fields left undefined are not changed.
 */
export const planAddonSave = (groups, all, foodId) => {
  const plan = { writes: [], notices: [], warnings: [] }
  const byId = new Map()
  const writeFor = (a) => {
    if (!byId.has(a.id)) byId.set(a.id, { id: a.id, label: a.name, veg: true })
    return byId.get(a.id)
  }
  const elsewhere = (a) => a.foodIds.length === 0 || a.foodIds.some((f) => f !== foodId)

  const named = groups.filter((g) => !isUngrouped(g))
  const groupOrders = orders(named.map((g) => [g.originalSortOrder, g.name.trim()]))

  for (const g of groups) {
    const name = isUngrouped(g) ? "" : g.name.trim()
    const order = isUngrouped(g) ? 0 : groupOrders[named.indexOf(g)]
    const target = { name, min: g.min, max: g.max, sortOrder: order }
    const dirty = !isUngrouped(g) && (g.originalName == null || isRenamed(g) || rulesChanged(g) || order !== g.originalSortOrder)
    const differs = (a) => a.groupName !== name || a.minSelect !== g.min || a.maxSelect !== g.max || a.groupSortOrder !== order

    // Every member of a changed group, so the shared rules stay consistent.
    if (dirty && g.originalName != null) {
      const members = all.filter((a) => a.groupName === g.originalName)
      for (const a of members) if (differs(a)) writeFor(a).group = target
      if ((isRenamed(g) || rulesChanged(g)) && members.some(elsewhere)) {
        plan.notices.push(`Group "${g.originalName}" is shared with other items. Its new name and rules apply to them too.`)
      }
    }

    // Whole-menu options are never edited from one item's page.
    const own = g.options.filter((o) => !isWholeMenu(o))
    const optionOrders = orders(own.map((o) => [o.source?.sortOrder ?? null, o.name.trim()]))
    own.forEach((o, i) => {
      const a = o.source
      if (a == null) {
        plan.writes.push({
          id: null,
          label: o.name.trim(),
          name: o.name.trim(),
          price: o.price,
          veg: o.veg,
          foodIds: [foodId],
          group: target,
          sortOrder: optionOrders[i],
        })
        return
      }
      const joining = !a.foodIds.includes(foodId)
      if (joining) writeFor(a).foodIds = [...a.foodIds, foodId]
      if (!isUngrouped(g) && (a.groupName !== name || (joining && differs(a)))) {
        writeFor(a).group = target
        if (a.groupName === "" && elsewhere(a)) {
          plan.notices.push(`"${a.name}" is also on other items and will move into "${name}" there.`)
        }
      }
      if (optionOrders[i] !== a.sortOrder) writeFor(a).sortOrder = optionOrders[i]
      if (o.name.trim() !== a.name) writeFor(a).name = o.name.trim()
      if (o.price !== a.price) writeFor(a).price = o.price
    })
  }

  const kept = new Set(groups.flatMap((g) => g.options.map((o) => o.source?.id)))
  for (const a of all) {
    if (!a.foodIds.includes(foodId) || kept.has(a.id)) continue
    const rest = a.foodIds.filter((f) => f !== foodId)
    if (rest.length === 0) {
      // An empty list would make it available on every item.
      plan.warnings.push(`"${a.name}" is only linked to this item; it stays linked (delete it from the Add-ons page instead).`)
    } else {
      writeFor(a).foodIds = rest
    }
  }

  const isEmpty = (w) => w.foodIds === undefined && w.group === undefined && w.sortOrder === undefined && w.name === undefined && w.price === undefined
  plan.writes.unshift(...[...byId.values()].filter((w) => !isEmpty(w)))
  return plan
}

/** Request body for one planned write, as the app's AddonRepository sends it. */
export const addonWriteBody = (w) => {
  if (w.id == null) {
    const g = w.group
    return {
      name: w.name,
      foodType: w.veg ? "veg" : "non-veg",
      description: "",
      price: w.price,
      image: "",
      foodIds: w.foodIds,
      isDefault: false,
      sortOrder: w.sortOrder,
      group: { name: g.name, minSelect: g.min, maxSelect: g.max < g.min ? g.min : g.max, sortOrder: g.sortOrder },
    }
  }
  const draft = {}
  if (w.name !== undefined) draft.name = w.name
  if (w.price !== undefined) draft.price = w.price
  return {
    ...(Object.keys(draft).length ? { draft } : {}),
    ...(w.foodIds !== undefined ? { foodIds: w.foodIds } : {}),
    ...(w.sortOrder !== undefined ? { sortOrder: w.sortOrder } : {}),
    ...(w.group !== undefined
      ? { group: { name: w.group.name, minSelect: w.group.min ?? 0, maxSelect: w.group.max ?? 1, sortOrder: w.group.sortOrder ?? 0 } }
      : {}),
  }
}
