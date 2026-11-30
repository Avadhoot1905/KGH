"use client";

import { useState } from "react";
import { FiEdit2, FiTrash2, FiPlus, FiX } from "react-icons/fi";
import {
  addNewBrandAction,
  editBrandAction,
  deleteBrandAction,
  addNewCategoryAction,
  editCategoryAction,
  deleteCategoryAction,
  addNewTypeAction,
  editTypeAction,
  deleteTypeAction,
  addNewCaliberAction,
  editCaliberAction,
  deleteCaliberAction,
  addNewTagAction,
  editTagAction,
  deleteTagAction,
  type AdminCatalogOverview,
  type AdminCatalogAttributeItem,
} from "@/actions/products";

type AttributeTabKey = "categories" | "brands" | "types" | "calibers" | "tags";

type AttributeConfig = {
  key: AttributeTabKey;
  label: string;
  singular: string;
  items: AdminCatalogAttributeItem[];
  onAdd: (name: string) => Promise<unknown>;
  onEdit: (oldName: string, newName: string) => Promise<unknown>;
  onDelete: (name: string) => Promise<unknown>;
};

type CatalogAttributeManagerProps = {
  overview: AdminCatalogOverview;
  onUpdated: () => Promise<void> | void;
  onClose: () => void;
};

/**
 * Unified admin manager for viewing, adding, renaming, and deleting
 * Categories, Brands, Types, Calibers, and Tags directly from /mod.
 */
export default function CatalogAttributeManager({
  overview,
  onUpdated,
  onClose,
}: CatalogAttributeManagerProps) {
  const [activeTab, setActiveTab] = useState<AttributeTabKey>("categories");
  const [newName, setNewName] = useState("");
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const configs: Record<AttributeTabKey, AttributeConfig> = {
    categories: {
      key: "categories",
      label: "Categories",
      singular: "Category",
      items: overview.categories,
      onAdd: addNewCategoryAction,
      onEdit: editCategoryAction,
      onDelete: deleteCategoryAction,
    },
    brands: {
      key: "brands",
      label: "Brands",
      singular: "Brand",
      items: overview.brands,
      onAdd: addNewBrandAction,
      onEdit: editBrandAction,
      onDelete: deleteBrandAction,
    },
    types: {
      key: "types",
      label: "Types",
      singular: "Type",
      items: overview.types,
      onAdd: addNewTypeAction,
      onEdit: editTypeAction,
      onDelete: deleteTypeAction,
    },
    calibers: {
      key: "calibers",
      label: "Calibers",
      singular: "Caliber",
      items: overview.calibers,
      onAdd: addNewCaliberAction,
      onEdit: editCaliberAction,
      onDelete: deleteCaliberAction,
    },
    tags: {
      key: "tags",
      label: "Tags",
      singular: "Tag",
      items: overview.tags,
      onAdd: (name) => addNewTagAction(name, false),
      onEdit: editTagAction,
      onDelete: deleteTagAction,
    },
  };

  const current = configs[activeTab];

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setBusyItem("__add__");
    setError(null);
    try {
      await current.onAdd(trimmed);
      setNewName("");
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to add ${current.singular.toLowerCase()}`);
    } finally {
      setBusyItem(null);
    }
  };

  const handleRename = async (item: AdminCatalogAttributeItem) => {
    const next = prompt(`Rename ${current.singular} "${item.name}" to:`, item.name);
    if (!next || next.trim() === "" || next.trim() === item.name) return;
    setBusyItem(item.name);
    setError(null);
    try {
      await current.onEdit(item.name, next.trim());
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to rename ${current.singular.toLowerCase()}`);
    } finally {
      setBusyItem(null);
    }
  };

  const handleDelete = async (item: AdminCatalogAttributeItem) => {
    const usageNote =
      item.count > 0
        ? ` It is currently used by ${item.count} product(s) and will be unlinked from them.`
        : "";
    if (!confirm(`Delete ${current.singular} "${item.name}"?${usageNote}`)) {
      return;
    }
    setBusyItem(item.name);
    setError(null);
    try {
      await current.onDelete(item.name);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to delete ${current.singular.toLowerCase()}`);
    } finally {
      setBusyItem(null);
    }
  };

  return (
    <section className="mb-8 rounded-xl border border-[#333] bg-[#141414] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2a2a2a] pb-3 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Manage Categories, Brands, Types, Calibers &amp; Tags
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Add, rename, or delete catalog attributes directly. Changes update Shop filters immediately.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg border border-[#333] text-gray-400 hover:text-white hover:bg-[#222] transition-colors cursor-pointer"
          aria-label="Close attribute manager"
        >
          <FiX size={16} />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-4">
        {(Object.keys(configs) as AttributeTabKey[]).map((key) => {
          const cfg = configs[key];
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setActiveTab(key);
                setNewName("");
                setError(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                isActive
                  ? "bg-red-600 border-red-600 text-white"
                  : "bg-[#1a1a1a] border-[#333] text-gray-300 hover:bg-[#222]"
              }`}
            >
              {cfg.label} ({cfg.items.length})
            </button>
          );
        })}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-700/40 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Quick Add Form */}
      <form onSubmit={handleAdd} className="flex flex-wrap gap-2 mb-4">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={`Add new ${current.singular.toLowerCase()}...`}
          className="flex-1 min-w-[200px] rounded-lg border border-[#333] bg-[#0f0f0f] px-3 py-1.5 text-sm text-white focus:outline-none focus:border-red-600"
        />
        <button
          type="submit"
          disabled={busyItem !== null || !newName.trim()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors"
        >
          <FiPlus size={14} />
          <span>Add {current.singular}</span>
        </button>
      </form>

      {/* Attribute List */}
      {current.items.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">
          No {current.label.toLowerCase()} found.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {current.items.map((item) => {
            const isBusy = busyItem === item.name;
            return (
              <div
                key={item.name}
                className="inline-flex items-center gap-2 rounded-lg border border-[#2f2f2f] bg-[#1c1c1c] px-3 py-1.5 text-sm text-white"
              >
                <span className="font-medium">{item.name}</span>
                <span className="text-xs text-gray-400">({item.count})</span>
                <button
                  type="button"
                  disabled={busyItem !== null}
                  onClick={() => void handleRename(item)}
                  title={`Rename ${item.name}`}
                  className="p-1 text-gray-400 hover:text-blue-400 rounded hover:bg-[#2a2a2a] disabled:opacity-40 cursor-pointer transition-colors"
                >
                  <FiEdit2 size={13} />
                </button>
                <button
                  type="button"
                  disabled={busyItem !== null}
                  onClick={() => void handleDelete(item)}
                  title={`Delete ${item.name}`}
                  className="p-1 text-gray-400 hover:text-red-500 rounded hover:bg-[#2a2a2a] disabled:opacity-40 cursor-pointer transition-colors"
                >
                  {isBusy ? (
                    <span className="text-[10px]">...</span>
                  ) : (
                    <FiTrash2 size={13} />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
