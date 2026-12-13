import { useState } from 'react';
import { BookOpen, Lightbulb, HelpCircle, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { ActiveRoute } from '../types/nexsys';
import { PAGE_GUIDES } from '../data/pageGuides';

interface GuideCardProps {
  route: ActiveRoute;
  beginnerMode: boolean;
}

export function GuideCard({ route, beginnerMode }: GuideCardProps) {
  const [expandedGlossary, setExpandedGlossary] = useState(true);
  const guide = PAGE_GUIDES[route];

  if (!beginnerMode || !guide) return null;

  return (
    <section
      aria-label="Beginner Learning Guide"
      className="mb-6 rounded-xl border border-cyan-500/35 bg-gradient-to-br from-cyan-950/35 via-[#131B2A] to-indigo-950/25 p-5 shadow-lg space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-400">
              In Simple Words &bull; Interactive Guide
            </span>
            <h2 className="text-sm font-bold text-white leading-tight">{guide.title}</h2>
          </div>
        </div>

        <button
          onClick={() => setExpandedGlossary((v) => !v)}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B0F17]/80 border border-[#1E293B] hover:border-cyan-500/40 text-[11px] font-mono text-slate-300 transition"
        >
          <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
          {expandedGlossary ? 'Hide Terms & Steps' : 'Show Terms & Steps'}
          {expandedGlossary ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Plain English + Everyday Analogy */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs leading-relaxed">
        <div className="rounded-lg bg-[#0B0F17]/75 border border-[#1E293B] p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 mb-1 flex items-center gap-1.5">
            <Sparkles className="w-3 h-3" /> What This Page Shows
          </div>
          <p className="text-slate-200">{guide.plainSummary}</p>
        </div>

        <div className="rounded-lg bg-[#0B0F17]/75 border border-[#1E293B] p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-amber-300 mb-1 flex items-center gap-1.5">
            <Lightbulb className="w-3 h-3" /> Real-Life Analogy
          </div>
          <p className="text-slate-200">{guide.analogy}</p>
        </div>
      </div>

      {expandedGlossary && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          {/* Step-by-step Try & Observe */}
          <div className="rounded-lg bg-[#0B0F17]/60 border border-[#1E293B] p-3.5 space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300">
              How to Try &amp; Observe Right Here
            </div>
            <ol className="space-y-1.5 text-xs text-slate-300 list-decimal list-inside">
              {guide.steps.map((step, i) => (
                <li key={i} className="leading-snug">
                  {step}
                </li>
              ))}
            </ol>
          </div>

          {/* Plain-English Terms Dictionary */}
          <div className="rounded-lg bg-[#0B0F17]/60 border border-[#1E293B] p-3.5 space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300">
              Word Translator (No Jargon)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {guide.glossary.map((item) => (
                <div
                  key={item.term}
                  className="rounded border border-[#1E293B] bg-[#131B2A]/80 px-2.5 py-1.5"
                >
                  <div className="text-[11px] font-semibold text-cyan-300">{item.term}</div>
                  <div className="text-[11px] text-slate-300 leading-snug">{item.plain}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

