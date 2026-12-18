import React, { useEffect, useState } from 'react';
import { Save, Server, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../api/client';

export const SettingsView: React.FC = () => {
  const [pythonUrl, setPythonUrl] = useState('http://127.0.0.1:8000');
  const [activeEngine, setActiveEngine] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    api.getHealth().then((h) => {
      setActiveEngine(h.engine);
      setPythonUrl(h.pythonBackendUrl);
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await api.saveSettings(pythonUrl);
      setMsg('Settings saved to SQLite configuration.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
          System Settings &amp; Solver Architecture
        </h1>
        <p className="text-sm text-[#555C57]">
          Runtime engine inspection, SQLite database persistence, and Python FastAPI / OR-Tools
          reference setup.
        </p>
      </div>

      <div className="bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#1C201D]">
          <Server className="w-4 h-4 text-[#1B4332]" />
          Active Execution Runtime
        </div>
        <div className="p-3 rounded border border-[#1B4332]/25 bg-[#E9F0EC] text-xs text-[#1B4332] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Embedded Exact Solver &amp; SQLite Engine Active</strong> ({activeEngine || 'node-sqlite-exact-solver'}).
            Runs real Martinez-Rueda polygon boolean clipping, conservative rasterisation, 4-point
            homography, lexicographic branch-and-bound optimisation, independent validation, and
            ACID SQLite persistence directly in this workspace.
          </div>
        </div>
        <div className="p-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] text-xs text-[#555C57] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#555C57]" />
          <div>
            <strong>Standalone Python 3.11+ Backend Source Included:</strong> Because native Python
            C++ wheels (OpenCV, Shapely, OR-Tools) are not pre-installed in this web sandbox, the
            complete Python FastAPI + OpenCV + Shapely + OR-Tools CP-SAT source code is provided
            under <span className="font-mono">/python-backend/</span> for local academic execution.
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-[#1C201D]">
          External Python FastAPI Bridge Configuration
        </h2>
        <div>
          <label className="block text-xs font-medium text-[#555C57] mb-1">
            Python FastAPI Endpoint URL
          </label>
          <input
            type="url"
            value={pythonUrl}
            onChange={(e) => setPythonUrl(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#E2DFD7]"
          />
        </div>
        {msg && <p className="text-xs text-[#1B4332] font-medium">{msg}</p>}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326]"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </form>

      <div className="bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-2 text-xs text-[#555C57]">
        <h2 className="text-sm font-semibold text-[#1C201D]">
          Python Backend Local Setup Instructions
        </h2>
        <pre className="p-3 rounded bg-[#F7F6F2] border border-[#E2DFD7] font-mono text-[11px] text-[#1C201D] overflow-x-auto">
{`cd python-backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000`}
        </pre>
      </div>
    </div>
  );
};
