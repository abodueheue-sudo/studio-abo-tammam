import React, { useState } from 'react';
import {
  Check,
  Clock,
  FolderOpen,
  Layers,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { StudioProject } from '../types/studio';

interface ProjectsViewProps {
  projects: StudioProject[];
  currentProjectId: string | null;
  currentProjectName: string;
  autoSaveEnabled: boolean;
  lastAutoSaveAt: number | null;
  onToggleAutoSave: (enabled: boolean) => void;
  onSaveCurrentAs: (name: string) => Promise<void>;
  onLoadProject: (project: StudioProject) => void;
  onRenameProject: (id: string, newName: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onCreateNewProject: () => void;
}

function formatArabicDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('ar-SA', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  currentProjectId,
  currentProjectName,
  autoSaveEnabled,
  lastAutoSaveAt,
  onToggleAutoSave,
  onSaveCurrentAs,
  onLoadProject,
  onRenameProject,
  onDeleteProject,
  onCreateNewProject,
}) => {
  const [newNameInput, setNewNameInput] = useState(currentProjectName || 'مشروع استوديو جديد');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSavingAs, setIsSavingAs] = useState(false);

  const handleSaveAsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNameInput.trim()) return;
    setIsSavingAs(true);
    try {
      await onSaveCurrentAs(newNameInput.trim());
    } finally {
      setIsSavingAs(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1300px] px-3 sm:px-5 py-4 space-y-4">
      {/* Top Save & Auto-Save Configuration Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              المشاريع المحفوظة محلياً (IndexedDB)
            </h1>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              تُحفظ كل طبقة (صورة الشخص + الزي + الإعدادات) بشكل مستقل وآمن على جهازك حتى بدون إنترنت.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSaveEnabled}
                onChange={(e) => onToggleAutoSave(e.target.checked)}
                className="h-4 w-4 accent-amber-600 rounded"
              />
              <span>الحفظ التلقائي الدوري (كل 30 ثانية)</span>
            </label>

            <button
              type="button"
              onClick={onCreateNewProject}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-bold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>مشروع جديد فارغ</span>
            </button>
          </div>
        </div>

        {/* Save Current Project Form */}
        <form
          onSubmit={handleSaveAsSubmit}
          className="mt-4 pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-2.5"
        >
          <input
            type="text"
            value={newNameInput}
            onChange={(e) => setNewNameInput(e.target.value)}
            placeholder="أدخل اسم المشروع للحفظ..."
            className="flex-1 min-w-[220px] rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:border-amber-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSavingAs || !newNameInput.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{isSavingAs ? 'جاري الحفظ...' : 'حفظ المشروع الحالي باسم جديد'}</span>
          </button>

          {lastAutoSaveAt && (
            <span className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <Clock className="h-3.5 w-3.5" />
              <span>آخر حفظ: {formatArabicDate(lastAutoSaveAt)}</span>
            </span>
          )}
        </form>
      </div>

      {/* Saved Projects List */}
      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white dark:bg-[#15171C] py-14 px-6 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-zinc-400 mb-3" />
          <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
            لا توجد مشاريع محفوظة بعد
          </h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
            أضف صورة الشخص والزي في مساحة العمل ثم اضغط «حفظ» لحفظ المشروع مع طبقاته المستقلة في IndexedDB.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((proj) => {
            const isActive = proj.id === currentProjectId;
            const isEditing = editingId === proj.id;
            const isDeleting = confirmDeleteId === proj.id;

            return (
              <article
                key={proj.id}
                className={`rounded-xl border bg-white dark:bg-[#15171C] p-3.5 flex flex-col justify-between transition-colors ${
                  isActive
                    ? 'border-amber-600'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div>
                  {/* Thumbnail Preview */}
                  <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-800 studio-checkerboard mb-3 flex items-center justify-center">
                    {proj.thumbnailDataUrl ? (
                      <img
                        src={proj.thumbnailDataUrl}
                        alt={proj.name}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <Layers className="h-8 w-8 text-zinc-400" />
                    )}
                  </div>

                  {/* Title / Inline Rename */}
                  {isEditing ? (
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        autoFocus
                        className="flex-1 rounded-md border border-amber-600 bg-white dark:bg-zinc-900 px-2.5 py-1 text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await onRenameProject(proj.id, editingText);
                          setEditingId(null);
                        }}
                        className="rounded-md bg-amber-600 p-1.5 text-white hover:bg-amber-700 cursor-pointer"
                        title="تأكيد التسمية"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-md bg-zinc-200 dark:bg-zinc-800 p-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                        title="إلغاء"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                      {proj.name}
                    </h3>
                  )}

                  {/* Unboxed Metadata */}
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {proj.personLayer.src ? 'صورة الشخص ✓' : 'بدون شخص'} ·{' '}
                    {proj.outfitLayer.src ? 'طبقة الزي ✓' : 'بدون زي'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    آخر تعديل: {formatArabicDate(proj.updatedAt)}
                  </p>
                </div>

                {/* Actions */}
                <div className="mt-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onLoadProject(proj)}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 py-2 px-3 text-xs font-bold hover:opacity-90 cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>فتح المشروع</span>
                  </button>

                  {!isEditing && (
                    <button
                      type="button"
                      title="إعادة تسمية"
                      onClick={() => {
                        setEditingId(proj.id);
                        setEditingText(proj.name);
                      }}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-2 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {isDeleting ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteProject(proj.id);
                          setConfirmDeleteId(null);
                        }}
                        className="rounded-lg bg-red-600 px-2.5 py-2 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-2 py-2 text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                      >
                        تراجع
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      title="حذف المشروع"
                      onClick={() => setConfirmDeleteId(proj.id)}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
