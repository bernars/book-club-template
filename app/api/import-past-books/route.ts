import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireAdmin } from '@/lib/route-auth'

const bookClubData = [
  { title: "An American Marriage", year: 2022, month: "November" },
  { title: "Caste", year: 2022, month: "December" },
  { title: "Love Marriage", year: 2023, month: "January" },
  { title: "Intimacies", year: 2023, month: "March" },
  { title: "Missing Hearts", year: 2023, month: "April" },
  { title: "Lessons in Chemistry", year: 2023, month: "May" },
  { title: "Hello Beautiful", year: 2023, month: "June" },
  { title: "Dutch House", year: 2023, month: "July" },
  { title: "Midnight Library", year: 2023, month: "August" },
  { title: "Demon Copperhead", year: 2023, month: "October" },
  { title: "Remarkably Bright Creatures", year: 2023, month: "November" },
  { title: "The Covenant of Water", author: "Abraham Verghese", year: 2023, month: "December" },
  { title: "Klara and the Sun", author: "Kazuo Ishiguro", year: 2024, month: "January" },
  { title: "Department of Speculation", year: 2024, month: "February" },
  { title: "Lady Tan's Circle of Women", year: 2024, month: "March" },
  { title: "Sapiens", year: 2024, month: "May" },
  { title: "The English Teacher", author: "Lily King", year: 2024, month: "June" },
  { title: "The Invisible Life of Addie LA Rue", year: 2024, month: "August" },
  { title: "Wandering Stars", author: "Tommy Orange", year: 2024, month: "September" },
  { title: "Joan is Okay", year: 2024, month: "October" },
  { title: "The Heaven & Earth Grocery Store", year: 2024, month: "November" },
  { title: "The Women & Birnam Wood", year: 2025, month: "February" },
  { title: "The Great Alone", author: "Kristin Hannah", year: 2025, month: "March" },
  { title: "Challenger", author: "Adam Higginbotham", year: 2025, month: "April" },
  { title: "James", author: "Percival Everett", year: 2025, month: "May" },
  { title: "The Frozen River", author: "Ariel Lawhon", year: 2025, month: "June" },
  { title: "Lucy by the Sea", author: "Elizabeth Strout", year: 2025, month: "August" },
  { title: "The House of Hidden Meanings", author: "RuPaul", year: 2025, month: "September" },
  { title: "Olive Kitteridge", author: "Elizabeth Strout", year: 2025, month: "October" },
  { title: "The Immortalists", author: "Chloe Benjamin", year: 2025, month: "November" },
  { title: "Being Mortal", author: "Atul Gawande", year: 2025, month: "December" },
  { title: "The Overstory", author: "Richard Powers", year: 2026, month: "January" },
  { title: "Abundance", author: "Ezra Klein & Derek Thompson", year: 2026, month: "February" },
  { title: "When Breath Becomes Air", author: "Paul Kalanithi", year: 2026, month: "April" },
  { title: "Behind The Beautiful Forevers", author: "Katherine Boo", year: 2026, month: "April" },
]

const monthMap: Record<string, number> = {
  'January': 1, 'February': 2, 'March': 3, 'April': 4, 'May': 5,
  'June': 6, 'July': 7, 'August': 8, 'September': 9, 'October': 10,
  'November': 11, 'December': 12,
}

function getDateFromMonthYear(month: string, year: number): string {
  const monthNum = monthMap[month] || 1
  return `${year}-${String(monthNum).padStart(2, '0')}-15`
}

export async function POST() {
  const denied = await requireAdmin()
  if (denied) return denied

  const supabase = supabaseAdmin

  const results = { created: 0, existing: 0, errors: [] as string[] }

  for (const bookData of bookClubData) {
    try {
      let title = bookData.title
      let author = bookData.author || ''

      // Parse author from title if not provided
      if (!author && title.includes(',')) {
        const parts = title.split(',')
        title = parts[0].trim()
        author = parts.slice(1).join(',').trim()
        author = author.replace(/\s*\([^)]*\)\s*/g, '').trim()
      }

      // Check if book exists
      const { data: existingBook } = await supabase
        .from('books')
        .select('id')
        .eq('title', title)
        .maybeSingle()

      let bookId = existingBook?.id

      if (!bookId) {
        const { data: newBook, error: bookError } = await supabase
          .from('books')
          .insert({ title, author })
          .select('id')
          .single()

        if (bookError) {
          results.errors.push(`Error creating book "${title}": ${bookError.message}`)
          continue
        }

        if (newBook) {
          bookId = newBook.id
          results.created++
        }
      } else {
        results.existing++
      }

      // Create meeting entry
      if (bookId) {
        const date = getDateFromMonthYear(bookData.month, bookData.year)

        const { data: existingMeeting } = await supabase
          .from('meetings')
          .select('id')
          .eq('book_id', bookId)
          .eq('date', date)
          .maybeSingle()

        if (!existingMeeting) {
          const { error: meetingError } = await supabase
            .from('meetings')
            .insert({ date, book_id: bookId, status: 'completed' })

          if (meetingError) {
            results.errors.push(`Error creating meeting for "${title}": ${meetingError.message}`)
          }
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      results.errors.push(`Error processing "${bookData.title}": ${message}`)
    }
  }

  return NextResponse.json(results)
}
