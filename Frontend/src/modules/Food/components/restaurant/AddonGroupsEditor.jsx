import { useState } from "react"
import { ArrowUp, ArrowDown, Trash2, Pencil, X, Plus, Minus, Check } from "lucide-react"
import {
  draftFromExisting,
  draftGroup,
  draftOption,
  draftOptionOf,
  groupAddons,
  isUngrouped,
  isWholeMenu,
} from "@food/utils/addonGroupPlan"

const money = (v) => (Number.isInteger(v) ? String(v) : Number(v).toFixed(2))
const priceLabel = (p) => (p === 0 ? "Free" : `₹${money(p)}`)

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-gray-100" aria-label="Close">
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

function Pick({ title, choices, onPick, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="max-h-[60vh] space-y-2 overflow-y-auto">
        {choices.map(([value, label], i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPick(value)}
            className="w-full rounded-xl bg-gray-50 px-4 py-3 text-left text-sm font-medium text-gray-900 hover:bg-gray-100"
          >
            {label}
          </button>
        ))}
      </div>
    </Modal>
  )
}

function OptionDialog({ option, onSave, onClose }) {
  const isNew = option.source == null
  const [name, setName] = useState(option.name)
  const [price, setPrice] = useState(isNew && option.price === 0 ? "" : money(option.price))
  const [veg, setVeg] = useState(option.veg)
  const save = (e) => {
    e.preventDefault()
    if (!name.trim()) return
    onSave({ ...option, name: name.trim(), price: Number(price) || 0, veg })
  }
  return (
    <Modal title={option.name ? "Edit option" : "New option"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Name</label>
          <input
            autoFocus
            maxLength={200}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Extra Cheese"
            className="h-11 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-gray-500"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Price (0 = Free)</label>
          <div className="flex h-11 items-center rounded-lg border border-gray-300 px-3 focus-within:border-gray-500">
            <span className="mr-1 text-sm text-gray-500">₹</span>
            <input
              inputMode="decimal"
              value={price}
              onChange={(e) => {
                const v = e.target.value
                if (/^\d*\.?\d{0,2}$/.test(v)) setPrice(v)
              }}
              placeholder="0"
              className="w-full text-sm outline-none"
            />
          </div>
        </div>
        {isNew ? (
          <label className="flex items-center justify-between text-sm font-medium text-gray-800">
            Veg
            <input type="checkbox" checked={veg} onChange={(e) => setVeg(e.target.checked)} className="h-4 w-4 accent-black" />
          </label>
        ) : (
          <p className="text-xs text-gray-500">
            Changing name or price needs admin re-approval and applies to every item using this add-on.
          </p>
        )}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-gray-300 py-2.5 text-sm font-medium">
            Cancel
          </button>
          <button type="submit" disabled={!name.trim()} className="flex-1 rounded-lg bg-black py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            Done
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Toggle({ off, on, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {[
        [off, false],
        [on, true],
      ].map(([label, v]) => (
        <button
          key={label}
          type="button"
          onClick={() => value !== v && onChange(v)}
          className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium ${
            value === v ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
          }`}
        >
          {value === v && <Check className="h-3 w-3" />}
          {label}
        </button>
      ))}
    </div>
  )
}

function Stepper({ label, value, lo, hi, onChange }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-gray-700">{label}</span>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Decrease ${label}`} disabled={value <= lo} onClick={() => onChange(value - 1)} className="rounded-full border border-gray-300 p-1 disabled:opacity-40">
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="w-5 text-center font-semibold">{value}</span>
        <button type="button" aria-label={`Increase ${label}`} disabled={value >= hi} onClick={() => onChange(value + 1)} className="rounded-full border border-gray-300 p-1 disabled:opacity-40">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

const IconBtn = ({ label, onClick, children, danger }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    disabled={!onClick}
    onClick={onClick || undefined}
    className={`rounded p-1.5 disabled:opacity-30 ${danger ? "text-red-600 hover:bg-red-50" : "text-gray-500 hover:bg-gray-100"}`}
  >
    {children}
  </button>
)

/**
 * "Add-on groups" on the restaurant item page, matching the restaurant app.
 * `groups` are drafts (utils/addonGroupPlan); `addons` is every add-on of the
 * restaurant; nothing is saved until the item is.
 */
export default function AddonGroupsEditor({ groups, setGroups, addons, itemIsVeg }) {
  const [picker, setPicker] = useState(null) // { title, choices, onPick }
  const [editing, setEditing] = useState(null) // { option, onSave }

  const updateGroup = (key, patch) => setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)))
  const swap = (list, a, b) => {
    const out = [...list]
    const i = out.indexOf(a)
    const j = out.indexOf(b)
    ;[out[i], out[j]] = [out[j], out[i]]
    return out
  }

  const insertGroup = (group) =>
    setGroups((gs) => {
      // The ungrouped card stays last.
      const i = gs.findIndex(isUngrouped)
      const out = [...gs]
      out.splice(i < 0 ? out.length : i, 0, group)
      return out
    })

  const addGroup = () => {
    const used = new Set(groups.map((g) => g.originalName))
    const reusable = [...new Set(addons.filter((a) => a.groupName && !used.has(a.groupName)).map((a) => a.groupName))]
    if (reusable.length === 0) {
      insertGroup(draftGroup())
      return
    }
    setPicker({
      title: "Add group",
      choices: [["", "Create a new group"], ...reusable.map((n) => [n, `Reuse existing group "${n}"`])],
      onPick: (choice) => {
        setPicker(null)
        if (choice === "") insertGroup(draftGroup())
        else {
          const members = groupAddons(addons.filter((a) => a.groupName === choice))[0][1]
          insertGroup(draftFromExisting(choice, addons, members))
        }
      },
    })
  }

  const newOption = (g) =>
    setEditing({
      option: draftOption({ veg: itemIsVeg }),
      onSave: (o) => updateGroup(g.key, { options: [...g.options, o] }),
    })

  const addOption = (g) => {
    const used = new Set(groups.flatMap((x) => x.options.map((o) => o.source?.id)))
    // An add-on lives in one group, so only free or same-group ones qualify.
    const free = addons.filter(
      (a) => a.foodIds.length > 0 && !used.has(a.id) && (a.groupName === "" || a.groupName === g.originalName),
    )
    if (free.length === 0) return newOption(g)
    setPicker({
      title: "Add option",
      choices: [["new", "Create a new add-on"], ...free.map((a) => [a, `${a.name} · ${priceLabel(a.price)}`])],
      onPick: (choice) => {
        setPicker(null)
        if (choice === "new") newOption(g)
        else updateGroup(g.key, { options: [...g.options, draftOptionOf(choice)] })
      },
    })
  }

  const named = groups.filter((g) => !isUngrouped(g))

  return (
    <div className="space-y-3">
      {groups.map((g) => {
        const i = named.indexOf(g)
        const own = g.options.filter((o) => !isWholeMenu(o))
        const multiple = g.max > 1
        return (
          <div key={g.key} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <div className="flex items-center gap-1">
              {isUngrouped(g) ? (
                <p className="flex-1 text-sm font-bold text-gray-900">Add-ons</p>
              ) : (
                <input
                  value={g.name}
                  maxLength={120}
                  onChange={(e) => updateGroup(g.key, { name: e.target.value })}
                  placeholder="Group name * (e.g. Choose Your Dips)"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm outline-none focus:border-gray-500"
                />
              )}
              {!isUngrouped(g) && (
                <>
                  <IconBtn label="Move group up" onClick={i > 0 ? () => setGroups((gs) => swap(gs, g, named[i - 1])) : null}>
                    <ArrowUp className="h-4 w-4" />
                  </IconBtn>
                  <IconBtn label="Move group down" onClick={i < named.length - 1 ? () => setGroups((gs) => swap(gs, g, named[i + 1])) : null}>
                    <ArrowDown className="h-4 w-4" />
                  </IconBtn>
                </>
              )}
              {/* A group made only of whole-menu add-ons cannot leave one item. */}
              {(own.length === g.options.length || own.length > 0) && (
                <IconBtn
                  label="Remove group from this item"
                  danger
                  onClick={() =>
                    setGroups((gs) =>
                      gs.flatMap((x) => {
                        if (x.key !== g.key) return [x]
                        const left = x.options.filter(isWholeMenu)
                        return left.length ? [{ ...x, options: left }] : []
                      }),
                    )
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </IconBtn>
              )}
            </div>

            {!isUngrouped(g) && (
              <div className="mt-3 space-y-2">
                <Toggle off="Optional" on="Required" value={g.min > 0} onChange={(v) => updateGroup(g.key, { min: v ? 1 : 0 })} />
                <Toggle
                  off="Single"
                  on="Multiple"
                  value={multiple}
                  onChange={(v) =>
                    updateGroup(g.key, v ? { max: g.min > 2 ? g.min : 2 } : { max: 1, min: Math.min(g.min, 1) })
                  }
                />
                {multiple && (
                  <div className="space-y-2 pt-1">
                    {g.min > 0 && <Stepper label="Minimum choices" value={g.min} lo={1} hi={g.max} onChange={(v) => updateGroup(g.key, { min: v })} />}
                    <Stepper label="Maximum choices" value={g.max} lo={g.min > 2 ? g.min : 2} hi={20} onChange={(v) => updateGroup(g.key, { max: v })} />
                  </div>
                )}
              </div>
            )}

            <div className="mt-2 divide-y divide-gray-100">
              {g.options.map((o) => {
                const j = own.indexOf(o)
                return (
                  <div key={o.key} className="flex items-center gap-1 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-900">{o.name}</p>
                      <p className="text-[11px] text-gray-500">
                        {[
                          priceLabel(o.price),
                          isWholeMenu(o) && "Applies to all items",
                          o.source == null && "New",
                          o.source?.approvalStatus === "pending" && "Pending approval",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {!isWholeMenu(o) && (
                      <>
                        <IconBtn label="Move option up" onClick={j > 0 ? () => updateGroup(g.key, { options: swap(g.options, o, own[j - 1]) }) : null}>
                          <ArrowUp className="h-4 w-4" />
                        </IconBtn>
                        <IconBtn label="Move option down" onClick={j < own.length - 1 ? () => updateGroup(g.key, { options: swap(g.options, o, own[j + 1]) }) : null}>
                          <ArrowDown className="h-4 w-4" />
                        </IconBtn>
                        <IconBtn
                          label="Edit option"
                          onClick={() =>
                            setEditing({
                              option: o,
                              onSave: (next) => updateGroup(g.key, { options: g.options.map((x) => (x.key === o.key ? next : x)) }),
                            })
                          }
                        >
                          <Pencil className="h-4 w-4" />
                        </IconBtn>
                        <IconBtn label="Remove option" danger onClick={() => updateGroup(g.key, { options: g.options.filter((x) => x.key !== o.key) })}>
                          <X className="h-4 w-4" />
                        </IconBtn>
                      </>
                    )}
                  </div>
                )
              })}
            </div>

            <button type="button" onClick={() => addOption(g)} className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline">
              <Plus className="h-4 w-4" /> Add option
            </button>
          </div>
        )
      })}

      <button
        type="button"
        onClick={addGroup}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-400 py-3 text-sm font-semibold text-blue-700 hover:bg-gray-50"
      >
        <Plus className="h-4 w-4" /> Add group
      </button>

      {picker && <Pick title={picker.title} choices={picker.choices} onPick={picker.onPick} onClose={() => setPicker(null)} />}
      {editing && (
        <OptionDialog
          option={editing.option}
          onClose={() => setEditing(null)}
          onSave={(o) => {
            editing.onSave(o)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}
